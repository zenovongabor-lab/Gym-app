import { FFT } from '../fft';

/**
 * Vocal separation with an MDX-Net model (UVR-MDX-NET-Voc_FT, ONNX).
 * The model takes a 2-channel complex STFT (n_fft 7680, hop 1024, 3072 bins x 256 frames = 261 120 samples)
 * and returns the vocal STFT. Instrumental = mix - vocals.
 * This file contains the STFT / iSTFT / overlap-add around the network; inference itself is injected so it can run on
 * onnxruntime-web (WebGPU / WASM) in the app and on WASM in Node tests.
 */
export const MDX = { nFft: 7680, hop: 1024, dimF: 3072, dimT: 256, sr: 44100 } as const;
export const CHUNK = MDX.hop * (MDX.dimT - 1); // 261120 samples ≈ 5.92 s

/** Exact complex DFT of arbitrary size N (Bluestein / chirp-z on top of a radix-2 FFT). */
export class Dft {
  readonly n: number;
  private m: number;
  private fft: FFT;
  private wr: Float64Array; private wi: Float64Array; // chirp e^{-i*pi*k^2/N}
  private br: Float64Array; private bi: Float64Array; // FFT of the conjugate chirp sequence
  private ar: Float64Array; private ai: Float64Array;
  constructor(n: number) {
    this.n = n;
    let m = 1; while (m < 2 * n - 1) m <<= 1;
    this.m = m;
    this.fft = new FFT(m);
    this.wr = new Float64Array(n); this.wi = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const ang = (Math.PI * ((k * k) % (2 * n))) / n;
      this.wr[k] = Math.cos(ang); this.wi[k] = -Math.sin(ang);
    }
    this.br = new Float64Array(m); this.bi = new Float64Array(m);
    this.br[0] = this.wr[0]; this.bi[0] = -this.wi[0];
    for (let k = 1; k < n; k++) { this.br[k] = this.br[m - k] = this.wr[k]; this.bi[k] = this.bi[m - k] = -this.wi[k]; }
    this.fft.transform(this.br, this.bi);
    this.ar = new Float64Array(m); this.ai = new Float64Array(m);
  }
  /** forward DFT: X[k] = sum x[n] e^{-2 pi i k n / N}. In-place on (re, im) of length N. */
  forward(re: Float64Array, im: Float64Array) {
    const { n, m, wr, wi, ar, ai, br, bi } = this;
    ar.fill(0); ai.fill(0);
    for (let k = 0; k < n; k++) { ar[k] = re[k] * wr[k] - im[k] * wi[k]; ai[k] = re[k] * wi[k] + im[k] * wr[k]; }
    this.fft.transform(ar, ai);
    for (let k = 0; k < m; k++) { const r = ar[k] * br[k] - ai[k] * bi[k]; ai[k] = ar[k] * bi[k] + ai[k] * br[k]; ar[k] = r; }
    // inverse FFT via conjugation
    for (let k = 0; k < m; k++) ai[k] = -ai[k];
    this.fft.transform(ar, ai);
    for (let k = 0; k < n; k++) {
      const cr = ar[k] / m, ci = -ai[k] / m;
      re[k] = cr * wr[k] - ci * wi[k]; im[k] = cr * wi[k] + ci * wr[k];
    }
  }
}

function hann(n: number) { return Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)); } // periodic

const reflect = (i: number, n: number) => { while (i < 0 || i >= n) i = i < 0 ? -i : 2 * (n - 1) - i; return i; };

/**
 * STFT of two real channels at once (packed as one complex signal).
 * Returns Float32Array laid out [4, dimF, frames] = (L re, L im, R re, R im), exactly the model input for one batch item.
 */
export function stftStereo(L: Float32Array, R: Float32Array, dft: Dft, win: Float64Array): Float32Array {
  const { nFft, hop, dimF } = MDX;
  const len = L.length;
  const frames = Math.floor(len / hop) + 1; // center=True
  const out = new Float32Array(4 * dimF * frames);
  const re = new Float64Array(nFft), im = new Float64Array(nFft);
  for (let f = 0; f < frames; f++) {
    const start = f * hop - nFft / 2;
    for (let i = 0; i < nFft; i++) { const j = reflect(start + i, len); re[i] = L[j] * win[i]; im[i] = R[j] * win[i]; }
    dft.forward(re, im);
    for (let k = 0; k < dimF; k++) {
      const nk = (nFft - k) % nFft;
      // unpack the two real spectra from the packed complex DFT
      const lr = 0.5 * (re[k] + re[nk]), li = 0.5 * (im[k] - im[nk]);
      const rr = 0.5 * (im[k] + im[nk]), ri = -0.5 * (re[k] - re[nk]);
      out[(0 * dimF + k) * frames + f] = lr; out[(1 * dimF + k) * frames + f] = li;
      out[(2 * dimF + k) * frames + f] = rr; out[(3 * dimF + k) * frames + f] = ri;
    }
  }
  return out;
}

/** Inverse of stftStereo (bins above dimF are zero). Returns [L, R] of length `len`. */
export function istftStereo(spec: Float32Array, frames: number, len: number, dft: Dft, win: Float64Array): [Float32Array, Float32Array] {
  const { nFft, hop, dimF } = MDX;
  const total = len + nFft;
  const oL = new Float64Array(total), oR = new Float64Array(total), norm = new Float64Array(total);
  const re = new Float64Array(nFft), im = new Float64Array(nFft);
  for (let f = 0; f < frames; f++) {
    re.fill(0); im.fill(0);
    // Z = Lfull + i*Rfull with Hermitian extension of each channel, then inverse DFT via conjugation
    for (let k = 0; k < dimF; k++) {
      const lr = spec[(0 * dimF + k) * frames + f], li = spec[(1 * dimF + k) * frames + f];
      const rr = spec[(2 * dimF + k) * frames + f], ri = spec[(3 * dimF + k) * frames + f];
      // Z[k] = L[k] + i R[k]
      re[k] += lr - ri; im[k] += li + rr;
      if (k > 0) { const nk = nFft - k; re[nk] += lr + ri; im[nk] += -li + rr; } // conj(L[k]) + i conj(R[k])
    }
    for (let k = 0; k < nFft; k++) im[k] = -im[k];
    dft.forward(re, im);
    const base = f * hop;
    for (let i = 0; i < nFft; i++) {
      const l = re[i] / nFft, r = -im[i] / nFft; // conj(DFT(conj Z))/N = l + i r
      oL[base + i] += l * win[i]; oR[base + i] += r * win[i]; norm[base + i] += win[i] * win[i];
    }
  }
  const L = new Float32Array(len), R = new Float32Array(len);
  for (let i = 0; i < len; i++) { const j = i + nFft / 2, w = norm[j] > 1e-8 ? norm[j] : 1; L[i] = oL[j] / w; R[i] = oR[j] / w; }
  return [L, R];
}

export type ModelRunner = (input: Float32Array, dims: [number, number, number, number]) => Promise<Float32Array>;

/** Separate the vocal stem from a (mono or stereo) 44.1 kHz signal. Overlap-add with a cross-fade hides chunk seams. */
export async function separateVocals(
  L: Float32Array, R: Float32Array, run: ModelRunner, onProgress?: (p: number) => void,
): Promise<[Float32Array, Float32Array]> {
  const len = L.length;
  const dft = new Dft(MDX.nFft), win = hann(MDX.nFft);
  const stride = Math.floor(CHUNK * 0.75);
  const outL = new Float32Array(len), outR = new Float32Array(len), wsum = new Float32Array(len);
  const fade = Float32Array.from({ length: CHUNK }, (_, i) => Math.max(0.02, Math.sin((Math.PI * (i + 0.5)) / CHUNK) ** 2));
  const nChunks = Math.max(1, Math.ceil(Math.max(0, len - CHUNK) / stride) + 1);
  for (let c = 0; c < nChunks; c++) {
    const s = Math.min(c * stride, Math.max(0, len - CHUNK));
    const cl = new Float32Array(CHUNK), cr = new Float32Array(CHUNK);
    cl.set(L.subarray(s, s + CHUNK)); cr.set(R.subarray(s, s + CHUNK)); // zero-padded when the signal is shorter
    const spec = stftStereo(cl, cr, dft, win);
    const frames = MDX.dimT;
    const out = await run(spec, [1, 4, MDX.dimF, frames]);
    const [vl, vr] = istftStereo(out, frames, CHUNK, dft, win);
    const n = Math.min(CHUNK, len - s);
    for (let i = 0; i < n; i++) { const w = c === 0 && i < CHUNK / 2 ? 1 : fade[i]; outL[s + i] += vl[i] * w; outR[s + i] += vr[i] * w; wsum[s + i] += w; }
    onProgress?.((c + 1) / nChunks);
  }
  for (let i = 0; i < len; i++) { const w = wsum[i] || 1; outL[i] /= w; outR[i] /= w; }
  return [outL, outR];
}
