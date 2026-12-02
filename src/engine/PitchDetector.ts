import { FFT } from './fft';
import { midiToFreq } from '../lib/music';

/**
 * Polyphonic pitch detector.
 *
 * Pipeline (per analysis frame):
 *   1. Hann window + zero-padded FFT -> magnitude spectrum
 *   2. Spectral peak picking (parabolic interpolation on log-magnitude)
 *   3. Iterative multi-F0 estimation (Klapuri-style "estimate & cancel"):
 *        - every candidate MIDI note scores the harmonic series it explains
 *          (harmonic summation with tolerance for inharmonicity)
 *        - ghost rejection: sub-harmonic / super-harmonic candidates are discarded
 *          unless their odd partials exist
 *        - the best candidate is accepted and its partials are *smoothly* subtracted
 *          from the residual (spectral-smoothness model) so notes that share partials
 *          (octaves, fifths) survive, while harmonics are NOT reported as extra notes
 */

export interface Detection {
  midi: number;
  /** Linear amplitude of the note's own partial energy (sinusoid-equivalent, FS = 1). */
  amp: number;
  /** Fraction (0..1) of the spectral peak mass explained by this note. */
  salience: number;
  /** diagnostics */
  feat?: { rel: number; r1: number; cover: number; order: number };
}

export interface PitchDetectorOptions {
  sampleRate: number;
  /** Analysis window length in samples (power of two). */
  frameSize: number;
  zeroPad?: number;
  minMidi?: number;
  maxMidi?: number;
  maxPolyphony?: number;
  /** 0..1 – higher means more sensitive (accepts weaker notes). */
  sensitivity?: number;
  a4?: number;
}

interface Peak { f: number; a: number; }

const MAX_HARMONICS = 12;
const MAX_ANALYSIS_HZ = 7500;

export class PitchDetector {
  readonly frameSize: number;
  readonly fftSize: number;
  private fft: FFT;
  private win: Float64Array;
  private re: Float64Array;
  private im: Float64Array;
  private mag: Float64Array;
  private winGain: number;
  private sr: number;
  private binHz: number;
  private minMidi: number;
  private maxMidi: number;
  private maxPoly: number;
  sensitivity: number;
  private a4: number;

  constructor(opts: PitchDetectorOptions) {
    this.sr = opts.sampleRate;
    this.frameSize = opts.frameSize;
    this.fftSize = opts.frameSize * (opts.zeroPad ?? 2);
    this.fft = new FFT(this.fftSize);
    this.win = new Float64Array(this.frameSize);
    let sum = 0;
    for (let i = 0; i < this.frameSize; i++) {
      this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.frameSize);
      sum += this.win[i];
    }
    this.winGain = 2 / sum; // sinusoid of amplitude A -> magnitude A
    this.re = new Float64Array(this.fftSize);
    this.im = new Float64Array(this.fftSize);
    this.mag = new Float64Array(this.fftSize / 2);
    this.binHz = this.sr / this.fftSize;
    this.minMidi = opts.minMidi ?? 28;
    this.maxMidi = opts.maxMidi ?? 96;
    this.maxPoly = opts.maxPolyphony ?? 8;
    this.sensitivity = opts.sensitivity ?? 0.5;
    this.a4 = opts.a4 ?? 440;
  }

  setA4(a4: number) { this.a4 = a4; }

  /** Peak-picked spectrum of one frame (exposed for diagnostics / tests). */
  analyse(frame: Float32Array | Float64Array): Peak[] {
    const { re, im, mag, win, fftSize, frameSize } = this;
    for (let i = 0; i < frameSize; i++) { re[i] = frame[i] * win[i]; im[i] = 0; }
    for (let i = frameSize; i < fftSize; i++) { re[i] = 0; im[i] = 0; }
    this.fft.transform(re, im);
    const nb = fftSize / 2;
    let maxMag = 0;
    for (let k = 0; k < nb; k++) {
      const m = Math.hypot(re[k], im[k]) * this.winGain;
      mag[k] = m;
      if (m > maxMag) maxMag = m;
    }
    return this.pickPeaks(maxMag);
  }

  private pickPeaks(maxMag: number): Peak[] {
    const { mag, binHz } = this;
    const kMin = Math.max(2, Math.floor(25 / binHz));
    const kMax = Math.min(mag.length - 2, Math.floor(MAX_ANALYSIS_HZ / binHz));
    // threshold: relative to loudest partial, with an absolute floor (~-92 dBFS)
    const relDb = 44 + 14 * this.sensitivity; // 44..58 dB dynamic range
    const floor = 6e-4 * (1.5 - this.sensitivity); // absolute partial floor (~ -64 dBFS at default)
    const thr = Math.max(maxMag * Math.pow(10, -relDb / 20), floor);
    // local-contrast window (~ 60 Hz) for noise-floor rejection
    const w = Math.max(4, Math.round(60 / binHz));
    const peaks: Peak[] = [];
    // running local mean via prefix sums
    const prefix = new Float64Array(kMax + w + 2);
    for (let k = 0; k < prefix.length - 1; k++) prefix[k + 1] = prefix[k] + (k < mag.length ? mag[k] : 0);
    for (let k = kMin; k <= kMax; k++) {
      const m = mag[k];
      if (m < thr || m < mag[k - 1] || m <= mag[k + 1] || m < mag[k - 2] * 0.999 || m <= mag[k + 2] * 0.999) continue;
      const lo = Math.max(0, k - w);
      const hi = Math.min(prefix.length - 2, k + w);
      const mean = (prefix[hi + 1] - prefix[lo]) / (hi - lo + 1);
      if (m < mean * 2.2) continue;
      // parabolic interpolation on log magnitude (exact for Gaussian-ish Hann lobe)
      const a = Math.log(mag[k - 1] + 1e-12), b = Math.log(m + 1e-12), c = Math.log(mag[k + 1] + 1e-12);
      const den = a - 2 * b + c;
      const d = den === 0 ? 0 : (0.5 * (a - c)) / den;
      peaks.push({ f: (k + d) * binHz, a: Math.exp(b - 0.25 * (a - c) * d) });
    }
    return peaks;
  }

  /** @param prior notes already sounding – they need less evidence to be *kept* than new notes need to be *created* */
  detect(frame: Float32Array | Float64Array, prior?: ReadonlySet<number>): Detection[] {
    const peaks = this.analyse(frame);
    if (peaks.length < 2) return [];
    return this.estimate(peaks, prior);
  }

  /** Multi-F0 estimation on a peak list. */
  estimate(peaks: Peak[], prior?: ReadonlySet<number>): Detection[] {
    const n = peaks.length;
    const pf = peaks.map((p) => p.f);
    const resid = peaks.map((p) => p.a); // residual amplitude of each peak
    const total = peaks.reduce((s, p) => s + Math.sqrt(p.a), 0) || 1;
    const maxPeak = peaks.reduce((s, p) => Math.max(s, p.a), 0);
    const results: Detection[] = [];
    const taken = new Set<number>();
    let firstExplained = 0;

    const findPeak = (f: number): number => {
      // binary search nearest peak, then check tolerance (~±45 cents, widened a little for high partials)
      let lo = 0, hi = n - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (pf[mid] < f) lo = mid + 1; else hi = mid;
      }
      const tol = f * 0.026;
      let best = -1, bestScore = 0;
      for (let i = Math.max(0, lo - 2); i <= Math.min(n - 1, lo + 1); i++) {
        const dist = Math.abs(pf[i] - f);
        if (dist > tol) continue;
        const score = resid[i] * (1 - 0.6 * (dist / tol));
        if (score > bestScore) { bestScore = score; best = i; }
      }
      return best;
    };

    const relFloor = 0.012 * maxPeak;
    const minRel = 0.07 - 0.05 * this.sensitivity; // min explained fraction of total spectral mass
    for (let iter = 0; iter < this.maxPoly; iter++) {
      let bestM = -1, bestS = 0;
      let bestMatch: number[] = [];
      for (let m = this.minMidi; m <= this.maxMidi; m++) {
        if (taken.has(m)) continue;
        const f0 = midiToFreq(m, this.a4);
        const match: number[] = new Array(MAX_HARMONICS + 1).fill(-1);
        let s = 0;
        let matched = 0;
        let hMax = 0;
        for (let h = 1; h <= MAX_HARMONICS; h++) {
          const fh = f0 * h * (1 + 0.00015 * h * h);
          if (fh > MAX_ANALYSIS_HZ) break;
          hMax = h;
          const idx = findPeak(fh);
          if (idx >= 0 && resid[idx] > relFloor) {
            match[h] = idx;
            matched++;
            s += Math.pow(resid[idx], 0.5) * (h <= 4 ? 1 : 0.8);
          }
        }
        if (matched < 3) continue;
        // ghost rejection: need two of the first three partials (rejects octave-below / twelfth-below ghosts)
        const lowCount = (match[1] >= 0 ? 1 : 0) + (match[2] >= 0 ? 1 : 0) + (match[3] >= 0 ? 1 : 0);
        if (lowCount < 2) continue;
        // an odd partial must exist (ghost an octave below only matches even partials)
        if (match[1] < 0 && match[3] < 0) continue;
        // the fundamental must be a real spectral peak, otherwise a chord's "virtual root" appears as a ghost.
        // Only the lowest bass register (weak fundamentals on real pianos / small speakers) may rely on partials 2-4.
        if (match[1] < 0 && (m >= 33 || match[2] < 0 || match[3] < 0 || match[4] < 0)) continue;
        // coverage penalty: a real note explains most of its low partials
        const cover = matched / Math.min(hMax, 8);
        const score = s * (0.55 + 0.45 * Math.min(1, cover)) * (prior?.has(m) ? 1.3 : 1);
        if (score > bestS) { bestS = score; bestM = m; bestMatch = match; }
      }
      if (bestM < 0) break;

      // --- subtract partials with a spectral-smoothness model
      const r = bestMatch.map((idx) => (idx >= 0 ? resid[idx] : 0));
      let energy = 0;
      let explained = 0;
      const sub: number[] = new Array(r.length).fill(0);
      for (let h = 1; h < r.length; h++) {
        if (bestMatch[h] < 0) continue;
        let e = r[h];
        if (h > 1) {
          // causal spectral-smoothness model: a partial is rarely much louder than the two before it,
          // so any excess belongs to *another* note sharing that frequency (octaves, fifths, chord tones).
          const ref = sub[h - 1] > 0 ? sub[h - 1] : h > 2 ? sub[h - 2] * 0.9 : 0;
          if (ref > 0) e = Math.min(e, ref * 0.95);
        }
        sub[h] = e;
        energy += e * e;
        explained += Math.sqrt(e);
      }
      const frac = explained / total;
      // a real note must own a clearly visible fundamental in the residual (kills ghosts built from leftover upper partials)
      const isPrior = prior?.has(bestM) ?? false;
      if (results.length > 0 && r[1] < (isPrior ? 0.025 : 0.06) * maxPeak) { taken.add(bestM); continue; }
      if (results.length === 0) {
        firstExplained = explained;
        if (frac < minRel) break;
      } else if (frac < minRel * (isPrior ? 0.4 : 1) || explained < (isPrior ? 0.06 : 0.15) * firstExplained) {
        if (isPrior) { taken.add(bestM); continue; }
        break;
      }

      for (let h = 1; h < r.length; h++) {
        const idx = bestMatch[h];
        if (idx >= 0) resid[idx] = Math.max(0, resid[idx] - sub[h]);
      }
      taken.add(bestM);
      // neighbours within a semitone share main-lobe leakage: don't allow them to become ghosts unless strong
      results.push({
        midi: bestM, amp: Math.sqrt(energy), salience: frac,
        feat: { rel: firstExplained > 0 ? explained / firstExplained : 1, r1: r[1] / maxPeak, cover: bestMatch.filter((x) => x >= 0).length, order: results.length },
      });
    }
    // acceptance rule learned from random-chord statistics: ghosts explain a small share relative to the
    // lead note and own a weak fundamental. Thresholds relax as sensitivity rises.
    const k = 1.6 - 1.2 * this.sensitivity;
    const kept = results.filter((d) => {
      if (d.feat!.order === 0) return true;
      const f = prior?.has(d.midi) ? 0.4 : 1;
      return d.feat!.rel >= 0.29 * k * f && d.feat!.r1 >= 0.13 * k * f;
    });
    return this.pruneNeighbours(kept);
  }

  /** Remove weak semitone neighbours of a much stronger note (leakage / vibrato flicker). */
  private pruneNeighbours(list: Detection[]): Detection[] {
    return list.filter((d) => !list.some((o) => o !== d && Math.abs(o.midi - d.midi) === 1 && o.amp > d.amp * 1.8));
  }
}
