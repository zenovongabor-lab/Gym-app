import { describe, it, expect } from 'vitest';
import { detectKey, detectScale, estimateTempo, estimateTimeSignature, analyseProgression, type ANote } from './Analysis';

const N = (midi: number, start: number, duration = 1, velocity = 90): ANote => ({ midi, start, duration, velocity });

describe('analysis', () => {
  const cMajorScale = [60, 62, 64, 65, 67, 69, 71, 72, 71, 69, 67, 65, 64, 62, 60].map((m, i) => N(m, i * 0.5, 0.5));
  it('detects C major', () => {
    const k = detectKey([...cMajorScale, N(48, 0, 4), N(55, 4, 4), N(60, 0, 8)]);
    expect(k?.name).toBe('C major');
  });
  it('detects A minor', () => {
    const am = [57, 59, 60, 62, 64, 65, 67, 69, 67, 65, 64, 62, 60, 59, 57].map((m, i) => N(m, i * 0.5, 0.5));
    const k = detectKey([...am, N(45, 0, 4), N(52, 4, 4), N(57, 0, 8), N(60, 0, 8), N(64, 0, 4)]);
    expect(k?.name).toBe('A minor');
    expect(detectScale(am, k)?.name).toMatch(/^A (Natural minor|Minor pentatonic|Dorian|Harmonic)/);
  });
  it('estimates tempo from onsets', () => {
    // 8th-note melody at 120 bpm (project bpm = 120)
    const notes = Array.from({ length: 64 }, (_, i) => N(60 + (i % 5), i * 0.5, 0.4, i % 2 === 0 ? 100 : 70));
    const t = estimateTempo(notes, 120)!;
    expect(Math.abs(t.bpm - 120)).toBeLessThan(3);
  });
  it('estimates 4/4 vs 3/4', () => {
    const four: ANote[] = [], three: ANote[] = [];
    for (let b = 0; b < 48; b++) {
      four.push(N(b % 4 === 0 ? 36 : 64, b, 0.9, b % 4 === 0 ? 110 : 60));
      three.push(N(b % 3 === 0 ? 36 : 64, b, 0.9, b % 3 === 0 ? 110 : 60));
    }
    expect(estimateTimeSignature(four)?.label).toBe('4/4');
    expect(estimateTimeSignature(three)?.label).toBe('3/4');
  });
  it('recognises a I–V–vi–IV progression with roman numerals', () => {
    const notes: ANote[] = [];
    const bars = [[48, 55, 60, 64, 67], [43, 50, 59, 62, 67], [45, 52, 60, 64, 69], [41, 48, 60, 65, 69]];
    bars.forEach((c, i) => c.forEach((m) => notes.push(N(m, i * 4, 4))));
    const key = detectKey(notes);
    const prog = analyseProgression(notes, 4, key);
    expect(prog.map((p) => p.chord.name)).toEqual(['C', 'G/G'.replace('/G', ''), 'Am', 'F']);
    expect(prog.map((p) => p.roman)).toEqual(['I', 'V', 'vi', 'IV']);
  });
});
