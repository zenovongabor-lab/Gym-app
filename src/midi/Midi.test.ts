import { describe, it, expect } from 'vitest';
import { exportMidi, PPQ } from './MidiExporter';
import { importMidi } from './MidiImporter';
import type { Note } from '../lib/types';

const mk = (id: number, midi: number, start: number, duration: number, velocity: number): Note =>
  ({ id, midi, start, duration, velocity, rawStart: start, rawDuration: duration });

describe('MIDI round trip', () => {
  it('preserves pitches, positions, durations, velocities, tempo and meter', () => {
    const notes = [mk(1, 60, 0, 1, 100), mk(2, 64, 0, 1, 64), mk(3, 67, 1.5, 0.25, 127), mk(4, 21, 7.125, 2, 1), mk(5, 108, 3, 0.5, 90)];
    const bin = exportMidi(notes, { bpm: 97.5, timeSig: { beats: 6, unit: 8 } });
    expect(String.fromCharCode(...bin.slice(0, 4))).toBe('MThd');
    const back = importMidi(bin);
    expect(back.bpm).toBeCloseTo(97.5, 1);
    expect(back.timeSig).toEqual({ beats: 6, unit: 8 });
    expect(back.notes).toHaveLength(notes.length);
    const sorted = [...notes].sort((a, b) => a.start - b.start || a.midi - b.midi);
    back.notes.forEach((n, i) => {
      expect(n.midi).toBe(sorted[i].midi);
      expect(n.velocity).toBe(sorted[i].velocity);
      expect(Math.abs(n.start - sorted[i].start)).toBeLessThan(1 / PPQ);
      expect(Math.abs(n.duration - sorted[i].duration)).toBeLessThan(1 / PPQ);
    });
  });
  it('handles same-pitch back-to-back notes', () => {
    const bin = exportMidi([mk(1, 60, 0, 1, 80), mk(2, 60, 1, 1, 90)], { bpm: 120, timeSig: { beats: 4, unit: 4 } });
    const back = importMidi(bin);
    expect(back.notes.map((n) => [n.start, n.duration, n.velocity])).toEqual([[0, 1, 80], [1, 1, 90]]);
  });
});
