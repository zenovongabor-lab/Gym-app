import { TranscriptionEngine } from './TranscriptionEngine';
import { renderNotes, type TestNote } from './synth.testutil';
import type { TranscriptionEvent } from './events';

const SR = 44100;

export interface Got { midi: number; start: number; end: number; velocity: number; }
export function transcribe(notes: TestNote[], seconds: number, settings = {}, noise = 0.0005): Got[] {
  const sig = renderNotes(notes, seconds, SR, noise);
  const open = new Map<number, { midi: number; start: number; velocity: number }>();
  const out: Got[] = [];
  const eng = new TranscriptionEngine(SR, (e: TranscriptionEvent) => {
    if (e.type === 'noteOn') open.set(e.id, { midi: e.midi, start: e.time, velocity: e.velocity });
    if (e.type === 'noteUpdate') { const o = open.get(e.id); if (o) o.velocity = e.velocity; }
    if (e.type === 'noteOff') { const o = open.get(e.id); if (o) { if (!e.discard) out.push({ ...o, end: e.time }); open.delete(e.id); } }
  }, settings);
  eng.reset();
  for (let i = 0; i < sig.length; i += 512) eng.push(sig.subarray(i, i + 512));
  eng.flush();
  return out.sort((a, b) => a.start - b.start || a.midi - b.midi);
}

/** Precision/recall with start tolerance, pitch exact. */
export function score(expected: TestNote[], got: Got[], tol = 0.12) {
  const used = new Set<number>();
  let tp = 0;
  for (const e of expected) {
    const i = got.findIndex((g, k) => !used.has(k) && g.midi === e.midi && Math.abs(g.start - e.start) <= tol);
    if (i >= 0) { used.add(i); tp++; }
  }
  return { tp, fn: expected.length - tp, fp: got.length - tp, precision: tp / Math.max(1, got.length), recall: tp / Math.max(1, expected.length) };
}

