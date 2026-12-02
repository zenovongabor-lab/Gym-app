import { describe, it, expect } from 'vitest';
import { ChordEngine } from './ChordEngine';
import { renderNotes, type TestNote } from './synth.testutil';
import { midiToFreq } from '../lib/music';

const SR = 44100;

/** A crude "produced song": piano chords + kick + hi-hats + snare noise + a vocal-like wandering melody. */
function song(chords: { notes: number[]; name: string }[], secPer: number) {
  const total = chords.length * secPer;
  const notes: TestNote[] = [];
  chords.forEach((c, i) => c.notes.forEach((m) => notes.push({ midi: m, start: i * secPer + 0.02, dur: secPer - 0.05, amp: 0.09 })));
  const sig = renderNotes(notes, total, SR, 0.001);
  let s = 3;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 - 0.5; };
  for (let t = 0; t < total; t += 0.25) {
    const i0 = Math.floor(t * SR);
    for (let i = 0; i < 0.04 * SR && i0 + i < sig.length; i++) sig[i0 + i] += rnd() * 0.25 * Math.exp(-i / (0.008 * SR)); // hat / snare noise
    if (Math.round(t / 0.25) % 2 === 0) for (let i = 0; i < 0.15 * SR && i0 + i < sig.length; i++) sig[i0 + i] += 0.3 * Math.sin((2 * Math.PI * 55 * i) / SR) * Math.exp(-i / (0.05 * SR)); // kick
  }
  const scale = [60, 62, 64, 65, 67, 69, 71, 72];
  for (let t = 0, k = 0; t < total; t += 0.4, k++) {
    const f = midiToFreq(scale[(k * 3 + 1) % scale.length] + 12 * (k % 2));
    const i0 = Math.floor(t * SR);
    for (let i = 0; i < 0.36 * SR && i0 + i < sig.length; i++) sig[i0 + i] += 0.05 * Math.sin((2 * Math.PI * f * i) / SR + 2 * Math.sin((2 * Math.PI * 5.5 * i) / SR)) * Math.min(1, i / 800);
  }
  return sig;
}

describe('ChordEngine (song mode)', () => {
  it('follows a pop progression through drums and a vocal-like melody', () => {
    const prog = [
      { notes: [48, 55, 60, 64, 67], name: 'C' }, { notes: [43, 50, 59, 62, 67], name: 'G' },
      { notes: [45, 52, 57, 60, 64], name: 'Am' }, { notes: [41, 48, 57, 60, 65], name: 'F' },
      { notes: [48, 55, 60, 64, 67], name: 'C' }, { notes: [43, 50, 59, 62, 67], name: 'G' },
      { notes: [41, 48, 57, 60, 65], name: 'F' }, { notes: [48, 55, 60, 64, 67], name: 'C' },
    ];
    const per = 2;
    const sig = song(prog, per);
    const seen: { t: number; name: string | null }[] = [];
    const eng = new ChordEngine({ sampleRate: SR }, (e) => { if (e.type === 'chord') seen.push({ t: e.time, name: e.name }); });
    eng.reset(0);
    for (let i = 0; i < sig.length; i += 512) eng.push(sig.subarray(i, i + 512), i);
    let ok = 0, tot = 0;
    for (const f of seen) {
      const idx = Math.floor(f.t / per);
      if (idx >= prog.length || f.t - idx * per < 0.7) continue; // skip transitions (window + smoothing lag)
      tot++;
      if (f.name?.split('/')[0] === prog[idx].name) ok++;
    }
    console.log(`SONG accuracy ${ok}/${tot} = ${(ok / tot).toFixed(2)}`);
    expect(ok / tot).toBeGreaterThan(0.75);
    const changes = seen.filter((f, i) => i && f.name !== seen[i - 1].name).length;
    expect(changes).toBeLessThan(prog.length * 4); // no wild flicker
  });
});
