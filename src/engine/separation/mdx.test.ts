import { describe, it, expect } from 'vitest';
import { CHUNK, Dft, MDX, separateVocals } from './mdx';

describe('MDX STFT plumbing', () => {
  it('Bluestein DFT equals the textbook DFT', () => {
    const n = 60, d = new Dft(n);
    const re = Float64Array.from({ length: n }, (_, i) => Math.sin(i * 0.7) + (i % 5)), im = Float64Array.from({ length: n }, (_, i) => Math.cos(i * 0.3));
    const xr = Float64Array.from(re), xi = Float64Array.from(im);
    d.forward(re, im);
    for (const k of [0, 1, 7, 33, 59]) {
      let sr = 0, si = 0;
      for (let t = 0; t < n; t++) { const a = (-2 * Math.PI * k * t) / n; sr += xr[t] * Math.cos(a) - xi[t] * Math.sin(a); si += xr[t] * Math.sin(a) + xi[t] * Math.cos(a); }
      expect(re[k]).toBeCloseTo(sr, 6); expect(im[k]).toBeCloseTo(si, 6);
    }
  });

  it('STFT -> iSTFT reproduces the signal (identity "model"), including across chunk seams', async () => {
    const len = Math.round(CHUNK * 1.8);
    const L = Float32Array.from({ length: len }, (_, i) => 0.4 * Math.sin(i * 0.05) + 0.2 * Math.sin(i * 0.31));
    const R = Float32Array.from({ length: len }, (_, i) => 0.3 * Math.sin(i * 0.11 + 1) + 0.1 * Math.sin(i * 0.007));
    // identity runner keeps only the bins the real model sees (below dimF): use a band-limited signal so nothing is lost
    const [oL, oR] = await separateVocals(L, R, async (x) => x);
    let eL = 0, eR = 0, sL = 0;
    for (let i = 2000; i < len - 2000; i++) { eL = Math.max(eL, Math.abs(oL[i] - L[i])); eR = Math.max(eR, Math.abs(oR[i] - R[i])); sL = Math.max(sL, Math.abs(L[i])); }
    expect(eL).toBeLessThan(0.01);
    expect(eR).toBeLessThan(0.01);
    void MDX;
  });
});
