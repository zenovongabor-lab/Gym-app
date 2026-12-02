import { FFT } from './fft';
import { pcName } from '../lib/music';
import type { TranscriptionEvent } from './events';

/**
 * "Song mode" engine for dense, mixed audio (drums, vocals, many instruments).
 * Instead of tracking individual notes it measures the energy in each of the 12 pitch classes
 * (a chromagram built from whitened spectral peaks), smooths it over ~0.5 s and matches chord templates,
 * with hysteresis so the chord only changes when the evidence really changes.
 */

interface Tpl { suffix: string; quality: string; w: [number, number][]; bias: number; }
const T = (suffix: string, quality: string, w: [number, number][], bias = 0): Tpl => ({ suffix, quality, w, bias });
const TEMPLATES: Tpl[] = [
  T('', 'major', [[0, 1], [4, 0.85], [7, 0.75]]),
  T('m', 'minor', [[0, 1], [3, 0.85], [7, 0.75]]),
  T('7', 'dominant 7th', [[0, 1], [4, 0.8], [7, 0.65], [10, 0.7]], -0.035),
  T('maj7', 'major 7th', [[0, 1], [4, 0.8], [7, 0.65], [11, 0.7]], -0.035),
  T('m7', 'minor 7th', [[0, 1], [3, 0.8], [7, 0.65], [10, 0.7]], -0.035),
  T('dim', 'diminished', [[0, 1], [3, 0.85], [6, 0.8]], -0.05),
  T('sus4', 'suspended 4th', [[0, 1], [5, 0.8], [7, 0.75]], -0.04),
  T('sus2', 'suspended 2nd', [[0, 1], [2, 0.8], [7, 0.75]], -0.04),
];

export interface ChordEngineOptions { sampleRate: number; gateDb?: number; }

export class ChordEngine {
  private sr: number;
  private N: number;
  private fft: FFT;
  private win: Float64Array;
  private re: Float64Array;
  private im: Float64Array;
  private ring: Float32Array;
  private write = 0;
  private filled = 0;
  private hopAcc = 0;
  private samples = 0;
  private origin = 0;
  private hop = 2048;
  private chroma = new Float64Array(12);
  private bass = new Float64Array(12);
  private tplNorm: { tpl: Tpl; root: number; v: Float64Array }[] = [];
  private cur: { root: number; tpl: Tpl } | null = null;
  private challenger: { key: string; count: number } | null = null;
  private gateDb: number;

  constructor(opts: ChordEngineOptions, private emit: (e: TranscriptionEvent) => void) {
    this.sr = opts.sampleRate;
    this.gateDb = opts.gateDb ?? -60;
    this.N = this.sr > 60000 ? 32768 : 16384;
    this.fft = new FFT(this.N);
    this.win = Float64Array.from({ length: this.N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.N));
    this.re = new Float64Array(this.N); this.im = new Float64Array(this.N);
    this.ring = new Float32Array(this.N);
    for (let root = 0; root < 12; root++) for (const tpl of TEMPLATES) {
      const v = new Float64Array(12);
      for (const [iv, w] of tpl.w) v[(root + iv) % 12] = w;
      const n = Math.hypot(...v);
      for (let i = 0; i < 12; i++) v[i] /= n;
      this.tplNorm.push({ tpl, root, v });
    }
  }

  configure(gateDb: number) { this.gateDb = gateDb; }
  reset(originFrame?: number) { this.origin = originFrame ?? this.samples; this.cur = null; this.challenger = null; this.chroma.fill(0); this.bass.fill(0); }
  flush() { /* chords are instantaneous; nothing to close */ }
  get time() { return (this.samples - this.origin) / this.sr; }

  push(chunk: Float32Array, startFrame?: number) {
    if (startFrame !== undefined) this.samples = startFrame;
    for (let i = 0; i < chunk.length; i++) {
      this.ring[this.write] = chunk[i];
      this.write = (this.write + 1) % this.N;
      if (this.filled < this.N) this.filled++;
      this.samples++;
      if (++this.hopAcc === this.hop) { this.hopAcc = 0; if (this.filled === this.N) this.step(); }
    }
  }

  private frameChroma(): { c: Float64Array; b: Float64Array; rmsDb: number } {
    const { N, re, im, win } = this;
    let e = 0;
    for (let i = 0; i < N; i++) {
      const x = this.ring[(this.write + i) % N];
      re[i] = x * win[i]; im[i] = 0; e += x * x;
    }
    this.fft.transform(re, im);
    const binHz = this.sr / N;
    const k0 = Math.floor(65 / binHz), k1 = Math.ceil(2100 / binHz);
    const mag = new Float64Array(k1 + 40);
    for (let k = Math.max(1, k0 - 40); k < k1 + 40 && k < N / 2; k++) mag[k] = Math.hypot(re[k], im[k]);
    // spectral whitening (local mean) + peak picking so broadband noise / drums contribute little
    const w = Math.max(6, Math.round(90 / binHz));
    const c = new Float64Array(12), b = new Float64Array(12);
    let run = 0;
    for (let k = Math.max(1, k0 - w); k <= k0 + w; k++) run += mag[k] ?? 0;
    for (let k = k0; k <= k1; k++) {
      run += (mag[k + w] ?? 0) - (mag[k - w - 1] ?? 0);
      const m = mag[k];
      if (m < mag[k - 1] || m <= mag[k + 1]) continue;
      const mean = run / (2 * w + 1);
      const a = m / (mean + 1e-9);
      if (a < 2.5) continue;
      // parabolic frequency
      const l = Math.log(mag[k - 1] + 1e-12), mm = Math.log(m + 1e-12), r = Math.log(mag[k + 1] + 1e-12);
      const den = l - 2 * mm + r;
      const d = den === 0 ? 0 : (0.5 * (l - r)) / den;
      const f = (k + d) * binHz;
      const midi = 69 + 12 * Math.log2(f / 440);
      const nearest = Math.round(midi), dev = Math.abs(midi - nearest);
      if (dev > 0.33) continue;
      const wt = Math.log(1 + a) * (1 - dev * 1.5) * Math.sqrt(m) / (1 + f / 1800);
      const pc = ((nearest % 12) + 12) % 12;
      c[pc] += wt;
      if (f < 260) b[pc] += wt;
    }
    return { c, b, rmsDb: 10 * Math.log10(e / N + 1e-14) };
  }

  private step() {
    const { c, b, rmsDb } = this.frameChroma();
    const t = this.time;
    if (t < 0) return;
    if (rmsDb < this.gateDb) { this.cur = null; this.emit({ type: 'chord', time: t, name: null, root: -1, bass: -1, quality: '', confidence: 0, pcs: [] }); return; }
    // exponential smoothing (~0.5 s) of the normalised chroma
    const norm = (v: Float64Array) => { const s = Math.max(...v) || 1; return v.map((x) => x / s); };
    const cn = norm(c), bn = norm(b);
    for (let i = 0; i < 12; i++) { this.chroma[i] = 0.62 * this.chroma[i] + 0.38 * cn[i]; this.bass[i] = 0.7 * this.bass[i] + 0.3 * bn[i]; }
    const ch = this.chroma;
    const cl = Math.hypot(...ch) || 1;
    let bassPc = 0;
    for (let i = 1; i < 12; i++) if (this.bass[i] > this.bass[bassPc]) bassPc = i;
    const bassOk = Math.max(...this.bass) > 0.25;

    const score = (root: number, tpl: Tpl, v: Float64Array) => {
      let s = 0;
      for (let i = 0; i < 12; i++) s += (ch[i] / cl) * v[i];
      s += tpl.bias;
      if (bassOk) s += bassPc === root ? 0.07 : v[bassPc] > 0 ? 0.02 : -0.02;
      return s;
    };
    let best = { s: -1, root: 0, tpl: TEMPLATES[0] };
    for (const t2 of this.tplNorm) { const s = score(t2.root, t2.tpl, t2.v); if (s > best.s) best = { s, root: t2.root, tpl: t2.tpl }; }

    if (best.s < 0.6) { this.cur = null; this.emit({ type: 'chord', time: t, name: null, root: -1, bass: -1, quality: '', confidence: best.s, pcs: [] }); return; }
    // hysteresis: switch only when the challenger wins clearly for 2 consecutive decisions
    if (this.cur) {
      const cv = this.tplNorm.find((x) => x.root === this.cur!.root && x.tpl === this.cur!.tpl)!;
      const curScore = score(this.cur.root, this.cur.tpl, cv.v);
      const key = `${best.root}${best.tpl.suffix}`;
      if (key !== `${this.cur.root}${this.cur.tpl.suffix}`) {
        if (best.s > curScore + 0.05) {
          this.challenger = this.challenger?.key === key ? { key, count: this.challenger.count + 1 } : { key, count: 1 };
          if (this.challenger.count >= 2) { this.cur = { root: best.root, tpl: best.tpl }; this.challenger = null; }
        } else this.challenger = null;
      } else this.challenger = null;
    } else this.cur = { root: best.root, tpl: best.tpl };

    const { root, tpl } = this.cur ?? { root: best.root, tpl: best.tpl };
    const bass = bassOk ? bassPc : root;
    const pcs = tpl.w.map(([iv]) => (root + iv) % 12);
    this.emit({
      type: 'chord', time: t, name: `${pcName(root)}${tpl.suffix}`,
      root, bass, quality: tpl.quality, confidence: Math.min(1, Math.max(0, best.s)), pcs,
    });
  }
}
