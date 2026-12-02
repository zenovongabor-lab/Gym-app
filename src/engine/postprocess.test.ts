import { describe, it, expect } from 'vitest';
import { refineOnsets, suppressHarmonicGhosts, type PNote } from './postprocess';
import { renderNotes } from './synth.testutil';

const N = (midi: number, start: number, end: number, velocity: number): PNote => ({ midi, start, end, velocity });

describe('suppressHarmonicGhosts', () => {
  it('drops weak notes on the harmonics of a stronger simultaneous note', () => {
    const notes = [N(48, 1, 3, 100), N(60, 1.01, 3, 55), N(67, 1.02, 3, 60), N(76, 1.0, 3, 70), N(64, 1.0, 3, 90)];
    const kept = suppressHarmonicGhosts(notes).map((n) => n.midi).sort();
    expect(kept).toEqual([48, 64]); // 60 (+12), 67 (+19), 76 (+28) are overtones of 48; 64 is a real chord tone
  });
  it('keeps a genuinely played octave (similar loudness) and notes that start later', () => {
    const notes = [N(48, 1, 3, 90), N(60, 1.0, 3, 85), N(67, 2.5, 3.5, 40)];
    expect(suppressHarmonicGhosts(notes)).toHaveLength(3);
  });
});

describe('refineOnsets', () => {
  it('moves sloppy note starts onto the real attacks', () => {
    const SR = 22050;
    const truth = [0.5, 1.0, 1.55, 2.1, 2.6];
    const mids = [60, 64, 67, 62, 65];
    const sig = renderNotes(truth.map((t, i) => ({ midi: mids[i], start: t, dur: 0.4, amp: 0.2 })), 3.5, SR, 0.0005);
    const wrong = truth.map((t, i) => N(mids[i], t + [0.055, -0.06, 0.04, -0.045, 0.05][i], t + 0.4, 90));
    const fixed = refineOnsets(wrong, sig, SR);
    const errBefore = wrong.map((n, i) => Math.abs(n.start - truth[i]));
    const errAfter = fixed.map((n, i) => Math.abs(n.start - truth[i]));
    console.log('onset error ms before', errBefore.map((e) => Math.round(e * 1000)), 'after', errAfter.map((e) => Math.round(e * 1000)));
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    expect(mean(errAfter)).toBeLessThan(mean(errBefore) * 0.5);
    expect(Math.max(...errAfter)).toBeLessThan(0.035);
  });
});
