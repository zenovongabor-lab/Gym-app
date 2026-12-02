import { describe, it, expect } from 'vitest';
import { recognizeChord } from './ChordRecognizer';

const n = (c: Record<string, number>) => c;
void n;
const name = (m: number[]) => recognizeChord(m)?.name ?? null;

describe('ChordRecognizer', () => {
  it('triads', () => {
    expect(name([60, 64, 67])).toBe('C');
    expect(name([57, 60, 64])).toBe('Am');
    expect(name([59, 62, 65])).toBe('Bdim');
    expect(name([60, 64, 68])).toBe('Caug');
    expect(name([60, 62, 67])).toBe('Csus2');
    expect(name([60, 65, 67])).toBe('Csus4');
  });
  it('sevenths', () => {
    expect(name([60, 64, 67, 71])).toBe('Cmaj7');
    expect(name([62, 65, 69, 72])).toBe('Dm7');
    expect(name([55, 59, 62, 65])).toBe('G7');
    expect(name([59, 62, 65, 68])).toBe('Bdim7');
    expect(name([59, 62, 65, 69])).toBe('Bm7b5');
  });
  it('extended chords', () => {
    expect(name([57, 60, 64, 67, 71])).toBe('Am9');
    expect(name([60, 64, 67, 71, 74])).toBe('Cmaj9');
    expect(name([55, 59, 62, 65, 69])).toBe('G9');
  });
  it('inversions are slash chords', () => {
    expect(name([52, 60, 67])).toBe('C/E');
    expect(name([43, 60, 64])).toBe('C/G');
  });
  it('doubled / spread voicings', () => {
    expect(name([36, 48, 55, 64, 72, 76])).toBe('C');
  });
  it('returns null for single notes', () => {
    expect(name([60])).toBeNull();
    expect(name([60, 72])).toBeNull();
  });
});
