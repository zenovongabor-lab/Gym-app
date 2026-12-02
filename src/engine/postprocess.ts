import { FFT } from './fft';
import { midiToFreq } from '../lib/music';

export interface PNote { midi: number; start: number; end: number; velocity: number; }

/**
 * Remove "harmonic ghosts": a struck note also radiates overtones (octave, octave+fifth, 2 octaves, 2 oct+major 3rd ...).
 * Neural transcribers sometimes report those as real notes - they look "musically right" but were never played.
 * A note is dropped when it sits exactly on a harmonic of a clearly louder note that started with it.
 * Genuine octave doublings are kept because a played octave is about as loud as its lower note.
 */
export function suppressHarmonicGhosts(notes: PNote[]): PNote[] {
  const INTERVALS: [number, number][] = [[12, 0.62], [19, 0.7], [24, 0.8], [28, 0.8], [31, 0.8], [34, 0.8]]; // [semitones, max loudness ratio of a ghost]; fitted on measured data: real chord tones sit at 0.65-0.87 of the lower note, ghosts at 0.53-0.72
  const byMidi = new Map<number, PNote[]>();
  for (const n of notes) { const a = byMidi.get(n.midi); a ? a.push(n) : byMidi.set(n.midi, [n]); }
  return notes.filter((b) => {
    for (const [iv, ratio] of INTERVALS) {
      const lowers = byMidi.get(b.midi - iv);
      if (!lowers) continue;
      for (const a of lowers) {
        const together = Math.abs(a.start - b.start) <= 0.09 && a.end > b.start + 0.03; // an overtone is born together with its fundamental; a later melody note is real
        if (together && b.velocity < a.velocity * ratio && b.end - b.start <= (a.end - a.start) * 1.35 + 0.05) return false;
      }
    }
    return true;
  });
}

/**
 * Snap note starts to the real attack in the audio. For each note we look at the energy rise (spectral flux)
 * around its fundamental and first partials and move the start to the strongest rise within a short window.
 * The note's end is kept, so durations stay right.
 */
export function refineOnsets(notes: PNote[], audio: Float32Array, sr: number, searchBefore = 0.09, searchAfter = 0.06): PNote[] {
  const N = 1024, hop = Math.round(sr * 0.008);
  const frames = Math.floor((audio.length - N) / hop);
  if (frames < 4) return notes;
  const fft = new FFT(N);
  const win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const nb = N / 2;
  const logMag: Float32Array[] = [];
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < N; i++) { re[i] = audio[f * hop + i] * win[i]; im[i] = 0; }
    fft.transform(re, im);
    const m = new Float32Array(nb);
    for (let k = 0; k < nb; k++) m[k] = Math.log1p(80 * Math.hypot(re[k], im[k]) / N);
    logMag.push(m);
  }
  const binHz = sr / N;
  const centre = (f: number) => (f * hop + N / 2) / sr; // frame centre time
  const rise = (f: number, bins: number[]) => {
    let s = 0;
    for (const b of bins) { const d = logMag[f][b] - logMag[f - 1][b]; if (d > 0) s += d; }
    return s;
  };
  return notes.map((n) => {
    const f0 = midiToFreq(n.midi);
    const bins: number[] = [];
    for (let h = 1; h <= 4; h++) { const k = Math.round((f0 * h) / binHz); if (k + 1 < nb) for (let j = -1; j <= 1; j++) if (k + j > 0) bins.push(k + j); }
    if (!bins.length) return n;
    const lo = Math.max(1, Math.floor(((n.start - searchBefore) * sr - N / 2) / hop)), hi = Math.min(frames - 1, Math.ceil(((n.start + searchAfter) * sr - N / 2) / hop));
    let best = -1, bestV = 0, sum = 0, cnt = 0;
    for (let f = lo; f <= hi; f++) { const v = rise(f, bins); sum += v; cnt++; if (v > bestV) { bestV = v; best = f; } }
    // only move the start when the attack is clearly there (well above the average rise in the window)
    if (best < 0 || cnt < 3 || bestV < 1.8 * (sum / cnt) || bestV < 0.4) return n;
    const start = Math.max(0, centre(best) - 0.012); // flux peaks lag the true attack by about one hop
    return { ...n, start, end: Math.max(n.end, start + 0.05) };
  });
}
