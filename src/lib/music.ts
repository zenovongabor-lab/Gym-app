export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
export const MIN_MIDI = 21; // A0
export const MAX_MIDI = 108; // C8

export const DEFAULT_A4 = 440;

export const midiToFreq = (m: number, a4 = DEFAULT_A4) => a4 * Math.pow(2, (m - 69) / 12);
export const freqToMidiFloat = (f: number, a4 = DEFAULT_A4) => 69 + 12 * Math.log2(f / a4);
export const freqToMidi = (f: number, a4 = DEFAULT_A4) => Math.round(freqToMidiFloat(f, a4));
export const pitchClass = (m: number) => ((m % 12) + 12) % 12;
export const octaveOf = (m: number) => Math.floor(m / 12) - 1;
export const noteName = (m: number) => `${NOTE_NAMES[pitchClass(m)]}${octaveOf(m)}`;
export const pcName = (pc: number) => NOTE_NAMES[((pc % 12) + 12) % 12];
export const isBlackKey = (m: number) => [1, 3, 6, 8, 10].includes(pitchClass(m));
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Cents deviation of a frequency from the nearest equal-tempered note. */
export const centsOff = (f: number, a4 = DEFAULT_A4) => {
  const m = freqToMidiFloat(f, a4);
  return (m - Math.round(m)) * 100;
};

export const beatsToSeconds = (beats: number, bpm: number) => (beats * 60) / bpm;
export const secondsToBeats = (sec: number, bpm: number) => (sec * bpm) / 60;

export function formatClock(sec: number) {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r.toFixed(2).padStart(5, '0')}`;
}
