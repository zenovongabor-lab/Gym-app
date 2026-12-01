import { pcName, pitchClass } from '../lib/music';

export interface ChordTemplate { suffix: string; quality: string; intervals: number[]; /** tones that must be present */ required: number[]; /** extra penalty for complexity */ cost: number; }

// weights: root and characteristic tones count more than the (often omitted) fifth.
export const CHORD_TEMPLATES: ChordTemplate[] = [
  { suffix: '', quality: 'major', intervals: [0, 4, 7], required: [0, 4], cost: 0 },
  { suffix: 'm', quality: 'minor', intervals: [0, 3, 7], required: [0, 3], cost: 0 },
  { suffix: 'dim', quality: 'diminished', intervals: [0, 3, 6], required: [0, 3, 6], cost: 0.02 },
  { suffix: 'aug', quality: 'augmented', intervals: [0, 4, 8], required: [0, 4, 8], cost: 0.02 },
  { suffix: 'sus2', quality: 'suspended 2nd', intervals: [0, 2, 7], required: [0, 2], cost: 0.03 },
  { suffix: 'sus4', quality: 'suspended 4th', intervals: [0, 5, 7], required: [0, 5], cost: 0.03 },
  { suffix: 'maj7', quality: 'major 7th', intervals: [0, 4, 7, 11], required: [0, 4, 11], cost: 0.03 },
  { suffix: 'm7', quality: 'minor 7th', intervals: [0, 3, 7, 10], required: [0, 3, 10], cost: 0.03 },
  { suffix: '7', quality: 'dominant 7th', intervals: [0, 4, 7, 10], required: [0, 4, 10], cost: 0.03 },
  { suffix: 'dim7', quality: 'diminished 7th', intervals: [0, 3, 6, 9], required: [0, 3, 6, 9], cost: 0.03 },
  { suffix: 'm7b5', quality: 'half-diminished 7th', intervals: [0, 3, 6, 10], required: [0, 3, 6, 10], cost: 0.03 },
  { suffix: 'mMaj7', quality: 'minor-major 7th', intervals: [0, 3, 7, 11], required: [0, 3, 11], cost: 0.06 },
  { suffix: '6', quality: 'major 6th', intervals: [0, 4, 7, 9], required: [0, 4, 9], cost: 0.06 },
  { suffix: 'm6', quality: 'minor 6th', intervals: [0, 3, 7, 9], required: [0, 3, 9], cost: 0.06 },
  { suffix: '7sus4', quality: 'dominant 7 sus4', intervals: [0, 5, 7, 10], required: [0, 5, 10], cost: 0.06 },
  { suffix: 'add9', quality: 'major add9', intervals: [0, 2, 4, 7], required: [0, 2, 4], cost: 0.05 },
  { suffix: 'madd9', quality: 'minor add9', intervals: [0, 2, 3, 7], required: [0, 2, 3], cost: 0.05 },
  { suffix: '9', quality: 'dominant 9th', intervals: [0, 2, 4, 7, 10], required: [0, 4, 10, 2], cost: 0.05 },
  { suffix: 'maj9', quality: 'major 9th', intervals: [0, 2, 4, 7, 11], required: [0, 4, 11, 2], cost: 0.05 },
  { suffix: 'm9', quality: 'minor 9th', intervals: [0, 2, 3, 7, 10], required: [0, 3, 10, 2], cost: 0.05 },
  { suffix: '7b9', quality: 'dominant 7 b9', intervals: [0, 1, 4, 7, 10], required: [0, 4, 10, 1], cost: 0.08 },
  { suffix: '7#9', quality: 'dominant 7 #9', intervals: [0, 3, 4, 7, 10], required: [0, 4, 10, 3], cost: 0.08 },
  { suffix: '11', quality: 'dominant 11th', intervals: [0, 2, 4, 5, 7, 10], required: [0, 10, 5, 2], cost: 0.08 },
  { suffix: 'm11', quality: 'minor 11th', intervals: [0, 2, 3, 5, 7, 10], required: [0, 3, 10, 5], cost: 0.08 },
  { suffix: '13', quality: 'dominant 13th', intervals: [0, 2, 4, 7, 9, 10], required: [0, 4, 10, 9], cost: 0.09 },
  { suffix: 'maj13', quality: 'major 13th', intervals: [0, 2, 4, 7, 9, 11], required: [0, 4, 11, 9], cost: 0.09 },
  { suffix: '5', quality: 'power chord', intervals: [0, 7], required: [0, 7], cost: 0.1 },
];

export interface Chord {
  /** Display name, e.g. "Cmaj7", "Dm7/F" */
  name: string;
  root: number; // pitch class 0..11
  bass: number; // pitch class of lowest note
  suffix: string;
  quality: string;
  /** 0..1 match quality */
  confidence: number;
  pitchClasses: number[];
  inversion: boolean;
}

/**
 * Identify a chord from sounding MIDI notes (optionally weighted).
 * Returns null for fewer than two distinct pitch classes.
 */
export function recognizeChord(midis: number[], weights?: number[]): Chord | null {
  if (midis.length === 0) return null;
  const mass = new Array(12).fill(0);
  let lowest = Infinity;
  midis.forEach((m, i) => { mass[pitchClass(m)] += weights?.[i] ?? 1; if (m < lowest) lowest = m; });
  return recognizeFromProfile(mass, pitchClass(lowest));
}

/** Core matcher operating on a 12-bin pitch-class mass profile (used by live display and progression analysis). */
export function recognizeFromProfile(mass: number[], bassPc: number): Chord | null {
  const max = Math.max(...mass);
  if (max <= 0) return null;
  // ignore faint pitch classes (< 12% of the strongest) – overtone bleed / noise
  const present = mass.map((v) => v / max >= 0.12);
  const pcs = present.map((p, i) => (p ? i : -1)).filter((i) => i >= 0);
  if (pcs.length < 2) return null;
  const norm = mass.map((v, i) => (present[i] ? v / max : 0));
  const totalPresent = norm.reduce((a, b) => a + b, 0);

  let best: { score: number; root: number; tpl: ChordTemplate } | null = null;
  for (let root = 0; root < 12; root++) {
    for (const tpl of CHORD_TEMPLATES) {
      // required tones
      let missingReq = 0;
      for (const iv of tpl.required) if (!present[(root + iv) % 12]) missingReq++;
      const optionalMissing = tpl.intervals.filter((iv) => !present[(root + iv) % 12] && !tpl.required.includes(iv)).length;
      if (missingReq > 0) continue;
      let covered = 0;
      for (const iv of tpl.intervals) covered += norm[(root + iv) % 12];
      const extra = totalPresent - covered;
      let score = covered / totalPresent; // how much of the played material the chord explains
      score -= 0.45 * (extra / totalPresent);
      score -= 0.06 * optionalMissing;
      score -= tpl.cost;
      if (root === bassPc) score += 0.08;
      if (!present[root]) score -= 0.3;
      if (pcs.length === 2 && tpl.suffix !== '5') score -= 0.25; // two notes are only a power chord / interval
      if (!best || score > best.score) best = { score, root, tpl };
    }
  }
  if (!best || best.score < 0.35) return null;
  const { root, tpl } = best;
  const slash = bassPc !== root && present[bassPc];
  const name = `${pcName(root)}${tpl.suffix}${slash ? '/' + pcName(bassPc) : ''}`;
  return {
    name, root, bass: bassPc, suffix: tpl.suffix, quality: tpl.quality,
    confidence: Math.max(0, Math.min(1, best.score)), pitchClasses: pcs, inversion: slash,
  };
}
