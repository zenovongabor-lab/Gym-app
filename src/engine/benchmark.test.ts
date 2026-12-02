import { describe, it, expect } from 'vitest';
import { renderNotes, type TestNote } from './synth.testutil';
import { score, type Got } from './testharness';
import { TranscriptionEngine } from './TranscriptionEngine';

const SR = 44100;

/** Room simulation: exponentially decaying noise impulse response (RT60 ~ `rt60` s) via sparse convolution + tone tilt. */
function room(sig: Float32Array, rt60: number, wet: number, seed = 5): Float32Array {
  let s = seed;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 - 0.5; };
  const len = Math.floor(rt60 * SR * 0.6);
  const taps: [number, number][] = [];
  for (let i = 0; i < 160; i++) { const d = Math.floor(Math.pow(rnd() + 0.5, 1.6) * len); taps.push([d, rnd() * Math.exp((-6.9 * d) / (rt60 * SR))]); }
  const out = Float32Array.from(sig);
  for (const [d, g] of taps) for (let i = 0; i + d < sig.length; i++) out[i + d] += sig[i] * g * wet;
  let lp = 0;
  for (let i = 0; i < out.length; i++) { lp += 0.35 * (out[i] - lp); out[i] = lp; } // dull mic
  return out;
}

function randomPiece(seed: number): TestNote[] {
  let s = seed;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const notes: TestNote[] = [];
  const roots = [48, 53, 55, 45];
  for (let bar = 0; bar < 6; bar++) {
    const r = roots[bar % 4];
    const t = 0.4 + bar * 1.6;
    const tones = [r, r + 7, r + 12 + (rnd() < 0.5 ? 4 : 3), r + 19 + (rnd() < 0.5 ? 0 : 2)];
    tones.forEach((m, i) => notes.push({ midi: m, start: t + i * 0.015, dur: 1.4, amp: 0.07 + rnd() * 0.05 }));
    for (let k = 0; k < 3; k++) notes.push({ midi: 72 + [0, 2, 4, 7, 9][Math.floor(rnd() * 5)], start: t + 0.4 + k * 0.4, dur: 0.35, amp: 0.1 + rnd() * 0.05 });
  }
  return notes;
}

describe('benchmark (harsh synthetic: room reverb, dull mic, noise)', () => {
  for (const [name, rt60, wet] of [['dry', 0.01, 0], ['small room', 0.4, 0.5], ['live room', 0.9, 0.8]] as const) {
    it(name, () => {
      let tp = 0, fp = 0, fn = 0;
      for (const seed of [11, 12, 13]) {
        const notes = randomPiece(seed);
        const dry = renderNotes(notes, 11, SR, 0.0008, seed);
        const sig = wet ? room(dry, rt60, wet, seed) : dry;
        // reuse the engine path through a rendered-signal transcribe helper
        const got = transcribeSignal(sig);
        const sc = score(notes, got, 0.15);
        tp += sc.tp; fp += sc.fp; fn += sc.fn;
      }
      const p = tp / (tp + fp), r = tp / (tp + fn), f1 = (2 * p * r) / (p + r);
      console.log(`BENCH ${name}: precision ${p.toFixed(2)} recall ${r.toFixed(2)} F1 ${f1.toFixed(2)} (tp ${tp} fp ${fp} fn ${fn})`);
      expect(f1).toBeGreaterThan(name === 'live room' ? 0.4 : 0.55);
    });
  }
});

function transcribeSignal(sig: Float32Array): Got[] {
  const open = new Map<number, { midi: number; start: number; velocity: number }>();
  const out: Got[] = [];
  const eng = new TranscriptionEngine(SR, (e) => {
    if (e.type === 'noteOn') open.set(e.id, { midi: e.midi, start: e.time, velocity: e.velocity });
    if (e.type === 'noteOff') { const o = open.get(e.id); if (o && !e.discard) out.push({ ...o, end: e.time }); open.delete(e.id); }
  });
  eng.reset(0);
  for (let i = 0; i < sig.length; i += 512) eng.push(sig.subarray(i, i + 512), i);
  eng.flush();
  return out;
}
