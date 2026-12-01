import { describe, it, expect } from 'vitest';
import { PitchDetector } from './PitchDetector';
import { renderNotes } from './synth.testutil';
import { noteName } from '../lib/music';

const SR = 44100;
const make = () => new PitchDetector({ sampleRate: SR, frameSize: 8192 });
function detectAt(notes: number[], opts: { amps?: number[] } = {}) {
  const sig = renderNotes(notes.map((m, i) => ({ midi: m, start: 0, dur: 1, amp: opts.amps?.[i] ?? 0.15 })), 0.6, SR);
  const frame = sig.subarray(3000, 3000 + 8192);
  return make().detect(frame).map((d) => d.midi).sort((a, b) => a - b);
}

describe('PitchDetector', () => {
  it('detects single notes across the keyboard without harmonics', () => {
    for (let m = 36; m <= 96; m += 1) {
      const got = detectAt([m]);
      expect(got.map(noteName), noteName(m)).toEqual([noteName(m)]);
    }
  });
  it('detects triads and 7ths', () => {
    expect(detectAt([60, 64, 67])).toEqual([60, 64, 67]);
    expect(detectAt([57, 60, 64])).toEqual([57, 60, 64]);
    expect(detectAt([48, 55, 59, 64])).toEqual([48, 55, 59, 64]);
    expect(detectAt([50, 57, 60, 65])).toEqual([50, 57, 60, 65]);
    expect(detectAt([43, 59, 62, 65])).toEqual([43, 59, 62, 65]);
  });
  it('keeps octave and fifth intervals', () => {
    expect(detectAt([48, 60])).toEqual([48, 60]);
    expect(detectAt([48, 55])).toEqual([48, 55]);
    expect(detectAt([36, 48, 60])).toEqual([36, 48, 60]);
  });
  it('handles unequal dynamics', () => {
    expect(detectAt([48, 72], { amps: [0.2, 0.1] })).toEqual([48, 72]);
  });
  it('returns nothing on silence/noise', () => {
    const sig = renderNotes([], 0.5, SR, 0.002);
    expect(make().detect(sig.subarray(0, 8192))).toEqual([]);
  });
});
