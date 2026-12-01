import { describe, it, expect } from 'vitest';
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

describe('TranscriptionEngine', () => {
  it('single note: pitch, timing and duration', () => {
    const got = transcribe([{ midi: 64, start: 0.5, dur: 1.0, amp: 0.2 }], 2.5);
    expect(got.length).toBe(1);
    expect(got[0].midi).toBe(64);
    expect(Math.abs(got[0].start - 0.5)).toBeLessThan(0.06);
    expect(Math.abs(got[0].end - 1.5)).toBeLessThan(0.2);
  });
  it('silence and noise produce no notes', () => {
    expect(transcribe([], 2, {}, 0.003)).toHaveLength(0);
  });
  it('chord progression (triads + 7th) with few spurious notes', () => {
    const notes: TestNote[] = [];
    const chords = [[48, 60, 64, 67], [41, 57, 60, 64], [43, 59, 62, 65], [48, 60, 64, 67, 71]];
    chords.forEach((c, i) => c.forEach((m) => notes.push({ midi: m, start: 0.3 + i * 1.2, dur: 1.0, amp: 0.1 })));
    const got = transcribe(notes, 6);
    const s = score(notes, got);
    console.log('chords', s, got.length);
    // chords sharing partials with an octave-doubled bass are the hardest case for spectral methods
    expect(s.recall).toBeGreaterThan(0.75);
    expect(s.precision).toBeGreaterThan(0.75);
  });
  it('arpeggio (overlapping notes, 250 ms apart)', () => {
    const notes: TestNote[] = [60, 64, 67, 72, 67, 64, 60].map((m, i) => ({ midi: m, start: 0.3 + i * 0.25, dur: 1.0, amp: 0.15 }));
    const got = transcribe(notes, 3.5);
    const s = score(notes, got);
    console.log('arpeggio', s);
    expect(s.recall).toBeGreaterThan(0.8);
    expect(s.precision).toBeGreaterThan(0.8);
  });
  it('fast monophonic melody (8ths at 150 bpm)', () => {
    const seq = [67, 69, 71, 72, 74, 72, 71, 69, 67, 64, 62, 64, 67];
    const notes: TestNote[] = seq.map((m, i) => ({ midi: m, start: 0.3 + i * 0.2, dur: 0.17, amp: 0.2 }));
    const got = transcribe(notes, 3.6);
    const s = score(notes, got, 0.1);
    console.log('melody', s);
    expect(s.recall).toBeGreaterThan(0.75);
    expect(s.precision).toBeGreaterThan(0.75);
  });
  it('repeated same-pitch notes are separated (re-articulation)', () => {
    const notes: TestNote[] = [0, 1, 2, 3].map((i) => ({ midi: 60, start: 0.3 + i * 0.4, dur: 0.33, amp: 0.2 }));
    const got = transcribe(notes, 2.6);
    console.log('repeat', got);
    expect(got.length).toBe(4);
  });
  it('bass + chord layering', () => {
    const notes: TestNote[] = [{ midi: 36, start: 0.3, dur: 1.5, amp: 0.25 }, ...[60, 64, 67].map((m) => ({ midi: m, start: 0.8, dur: 1.0, amp: 0.1 }))];
    const got = transcribe(notes, 3);
    const s = score(notes, got);
    console.log('bass+chord', s);
    expect(s.recall).toBeGreaterThanOrEqual(0.75);
    expect(s.precision).toBeGreaterThan(0.75);
  });
});
