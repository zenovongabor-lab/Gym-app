import { pcName, pitchClass } from '../lib/music';
import { recognizeFromProfile, type Chord } from './ChordRecognizer';

export interface ANote { midi: number; start: number; duration: number; velocity: number; }

// ---------------------------------------------------------------- key & scale
const KS_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KS_MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function corr(a: number[], b: number[]) {
  const n = a.length;
  const ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return da && db ? num / Math.sqrt(da * db) : 0;
}

export function pitchClassHistogram(notes: ANote[]): number[] {
  const h = new Array(12).fill(0);
  for (const n of notes) h[pitchClass(n.midi)] += Math.max(0.05, n.duration) * (0.5 + n.velocity / 127);
  return h;
}

export interface KeyResult { tonic: number; mode: 'major' | 'minor'; name: string; confidence: number; }

/** Krumhansl–Schmuckler key finding. */
export function detectKey(notes: ANote[]): KeyResult | null {
  if (notes.length < 3) return null;
  const h = pitchClassHistogram(notes);
  const ranked: { tonic: number; mode: 'major' | 'minor'; r: number }[] = [];
  for (let t = 0; t < 12; t++) {
    const rot = (p: number[]) => p.map((_, i) => p[(i - t + 12) % 12]);
    ranked.push({ tonic: t, mode: 'major', r: corr(h, rot(KS_MAJOR)) });
    ranked.push({ tonic: t, mode: 'minor', r: corr(h, rot(KS_MINOR)) });
  }
  ranked.sort((a, b) => b.r - a.r);
  const best = ranked[0];
  const gap = best.r - ranked[1].r;
  return {
    tonic: best.tonic, mode: best.mode,
    name: `${pcName(best.tonic)} ${best.mode}`,
    confidence: Math.max(0, Math.min(1, best.r * 0.7 + gap * 3)),
  };
}

export const SCALES: { name: string; steps: number[] }[] = [
  { name: 'Major (Ionian)', steps: [0, 2, 4, 5, 7, 9, 11] },
  { name: 'Natural minor (Aeolian)', steps: [0, 2, 3, 5, 7, 8, 10] },
  { name: 'Harmonic minor', steps: [0, 2, 3, 5, 7, 8, 11] },
  { name: 'Melodic minor', steps: [0, 2, 3, 5, 7, 9, 11] },
  { name: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
  { name: 'Phrygian', steps: [0, 1, 3, 5, 7, 8, 10] },
  { name: 'Lydian', steps: [0, 2, 4, 6, 7, 9, 11] },
  { name: 'Mixolydian', steps: [0, 2, 4, 5, 7, 9, 10] },
  { name: 'Locrian', steps: [0, 1, 3, 5, 6, 8, 10] },
  { name: 'Major pentatonic', steps: [0, 2, 4, 7, 9] },
  { name: 'Minor pentatonic', steps: [0, 3, 5, 7, 10] },
  { name: 'Blues', steps: [0, 3, 5, 6, 7, 10] },
];

export interface ScaleResult { tonic: number; name: string; notes: string[]; coverage: number; }

/** Best-fitting scale for the played pitch classes (prefers the detected tonic when ties occur). */
export function detectScale(notes: ANote[], keyHint?: KeyResult | null): ScaleResult | null {
  if (notes.length < 3) return null;
  const h = pitchClassHistogram(notes);
  const total = h.reduce((a, b) => a + b, 0) || 1;
  let best: ScaleResult & { score: number } | null = null;
  for (let t = 0; t < 12; t++) {
    for (const sc of SCALES) {
      const set = new Set(sc.steps.map((s) => (s + t) % 12));
      let inside = 0;
      for (let pc = 0; pc < 12; pc++) if (set.has(pc)) inside += h[pc];
      const coverage = inside / total;
      // Occam: fewer scale tones is a stronger claim when coverage is equal; tonic emphasis
      let score = coverage - 0.012 * sc.steps.length + 0.05 * (h[t] / total);
      if (keyHint && t === keyHint.tonic) score += 0.03;
      if (keyHint && sc.name.startsWith(keyHint.mode === 'major' ? 'Major (' : 'Natural')) score += 0.02;
      if (!best || score > best.score) best = { score, tonic: t, name: `${pcName(t)} ${sc.name}`, notes: sc.steps.map((s) => pcName(t + s)), coverage };
    }
  }
  return best;
}

// ---------------------------------------------------------------- tempo
export interface TempoResult { bpm: number; confidence: number; }

/** Autocorrelation of the velocity-weighted onset train; log-normal prior around 110 BPM. */
export function estimateTempo(notes: ANote[], projectBpm: number): TempoResult | null {
  if (notes.length < 6) return null;
  const sec = (b: number) => (b * 60) / projectBpm;
  const onsets = new Map<number, number>();
  for (const n of notes) {
    const k = Math.round(sec(n.start) * 100); // 10 ms bins
    onsets.set(k, (onsets.get(k) ?? 0) + 0.4 + n.velocity / 127);
  }
  const maxK = Math.max(...onsets.keys());
  if (maxK < 150) return null;
  const train = new Float32Array(maxK + 40);
  for (const [k, v] of onsets) {
    // slight smoothing so near-simultaneous onsets still align
    for (let d = -1; d <= 1; d++) if (k + d >= 0) train[k + d] += v * (d === 0 ? 1 : 0.5);
  }
  let best = { bpm: 0, score: -1 };
  let sum = 0, cnt = 0;
  const scores: { bpm: number; score: number }[] = [];
  for (let bpm = 55; bpm <= 200; bpm += 0.5) {
    const lag = 6000 / bpm; // in 10 ms bins
    let acc = 0;
    // beat comb: sum onset energy at integer multiples of the period, tolerating phase
    for (let phase = 0; phase < lag; phase += Math.max(1, lag / 16)) {
      let s = 0;
      for (let t = phase; t < train.length; t += lag) s += train[Math.round(t)] ?? 0;
      acc = Math.max(acc, s / Math.max(1, (train.length - phase) / lag));
    }
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 110) / 0.55) ** 2);
    const score = acc * (0.55 + 0.45 * prior);
    scores.push({ bpm, score });
    sum += score; cnt++;
    if (score > best.score) best = { bpm, score };
  }
  const mean = sum / cnt;
  if (best.score <= 0) return null;
  return { bpm: Math.round(best.bpm * 2) / 2, confidence: Math.max(0, Math.min(1, (best.score / mean - 1) / 3)) };
}

// ---------------------------------------------------------------- meter
export interface MeterResult { beats: number; unit: number; label: string; confidence: number; }

/** Chooses among 2/4, 3/4, 4/4, 6/8 by comparing accent periodicity of strong (low / loud) onsets per beat. */
export function estimateTimeSignature(notes: ANote[]): MeterResult | null {
  if (notes.length < 8) return null;
  const lastBeat = Math.max(...notes.map((n) => n.start)) + 1;
  const nb = Math.ceil(lastBeat);
  if (nb < 8) return null;
  const acc = new Float32Array(nb + 1);
  for (const n of notes) {
    const b = Math.round(n.start);
    if (Math.abs(n.start - b) > 0.25) continue;
    acc[b] += (n.velocity / 127) * (1 + Math.max(0, (72 - n.midi) / 36));
  }
  const score = (p: number) => {
    let best = 0;
    for (let phase = 0; phase < p; phase++) {
      let on = 0, onN = 0, off = 0, offN = 0;
      for (let i = 0; i < nb; i++) { if ((i - phase) % p === 0) { on += acc[i]; onN++; } else { off += acc[i]; offN++; } }
      best = Math.max(best, onN && offN ? on / onN - off / offN : 0);
    }
    return best;
  };
  const cands = [
    { beats: 4, unit: 4, s: score(4) * 1.0 },
    { beats: 3, unit: 4, s: score(3) * 1.02 },
    { beats: 2, unit: 4, s: score(2) * 0.8 },
  ];
  cands.sort((a, b) => b.s - a.s);
  const total = cands.reduce((a, c) => a + Math.max(0, c.s), 0) || 1;
  const c = cands[0];
  return { beats: c.beats, unit: c.unit, label: `${c.beats}/${c.unit}`, confidence: Math.max(0, Math.min(1, c.s / total)) };
}

// ---------------------------------------------------------------- progression
export interface ProgressionSegment { start: number; end: number; chord: Chord; roman?: string; }

const ROMAN = ['I', 'bII', 'II', 'bIII', 'III', 'IV', '#IV', 'V', 'bVI', 'VI', 'bVII', 'VII'];

export function romanNumeral(chord: Chord, key: KeyResult | null): string | undefined {
  if (!key) return undefined;
  const rel = (chord.root - key.tonic + 12) % 12;
  // in minor keys use the relative-major numbering shifted so that i, III, iv, v, VI, VII read naturally
  const base = key.mode === 'minor' ? ((rel + 3) % 12) : rel;
  let r = ROMAN[base];
  const q = chord.suffix;
  const minorish = /^m(?!aj)/.test(q) || q.startsWith('dim') || q === 'm7b5';
  if (minorish) r = r.toLowerCase();
  if (q.startsWith('dim') || q === 'm7b5') r = r + (q === 'm7b5' ? 'ø' : '°');
  if (q === 'aug') r += '+';
  const ext = q.replace(/^m(?!aj)/, '').replace(/^dim/, '');
  if (ext && ext !== 'aug' && ext !== 'm7b5') r += ext;
  if (key.mode === 'minor') {
    // convert numerals measured from relative major back to the minor tonic numbering (e.g. VI stays VI)
    return r;
  }
  return r;
}

/** Segment the performance into chords (default: per half bar) and merge repeats. */
export function analyseProgression(notes: ANote[], beatsPerBar: number, key: KeyResult | null, segBeats?: number): ProgressionSegment[] {
  if (notes.length === 0) return [];
  const seg = segBeats ?? Math.max(1, beatsPerBar / 2);
  const end = Math.max(...notes.map((n) => n.start + n.duration));
  const out: ProgressionSegment[] = [];
  for (let s = 0; s < end; s += seg) {
    const e = s + seg;
    const mass = new Array(12).fill(0);
    let lowest = Infinity;
    for (const n of notes) {
      const ov = Math.min(e, n.start + n.duration) - Math.max(s, n.start);
      if (ov <= 0.05) continue;
      mass[pitchClass(n.midi)] += ov * (0.4 + n.velocity / 127) * (n.midi < 55 ? 1.4 : 1);
      if (n.midi < lowest) lowest = n.midi;
    }
    if (!isFinite(lowest)) continue;
    const chord = recognizeFromProfile(mass, pitchClass(lowest));
    if (!chord) continue;
    const prev = out[out.length - 1];
    if (prev && prev.chord.name === chord.name && Math.abs(prev.end - s) < 1e-6) prev.end = e;
    else out.push({ start: s, end: e, chord, roman: romanNumeral(chord, key) });
  }
  return out;
}
