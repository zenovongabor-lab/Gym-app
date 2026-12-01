import { midiToFreq } from '../lib/music';

export interface TestNote { midi: number; start: number; dur: number; amp?: number; }

/** Piano-ish additive synth with inharmonicity, per-partial decay and noise – used only by tests. */
export function renderNotes(notes: TestNote[], seconds: number, sr: number, noise = 0.0005, seed = 1): Float32Array {
  const out = new Float32Array(Math.ceil(seconds * sr));
  let s = seed;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 - 0.5; };
  for (const n of notes) {
    const f0 = midiToFreq(n.midi);
    const amp = n.amp ?? 0.2;
    const B = 0.0002 + 0.00002 * Math.max(0, 48 - n.midi) ** 1.2 * 0.1;
    const i0 = Math.floor(n.start * sr);
    const len = Math.floor((n.dur + 0.15) * sr);
    const partials: { w: number; a: number; d: number; ph: number }[] = [];
    for (let h = 1; h <= 14; h++) {
      const f = f0 * h * Math.sqrt(1 + B * h * h);
      if (f > sr * 0.45) break;
      partials.push({ w: (2 * Math.PI * f) / sr, a: amp / Math.pow(h, 0.9) * (h % 5 === 0 ? 0.5 : 1), d: 1.2 + 0.5 * h, ph: 0.3 * rnd() });
    }
    for (let i = 0; i < len && i0 + i < out.length; i++) {
      const t = i / sr;
      let env = Math.min(1, t / 0.006);
      if (t > n.dur) env *= Math.max(0, 1 - (t - n.dur) / 0.12);
      let v = 0;
      for (const p of partials) v += p.a * Math.exp(-p.d * t * (midiToFreq(n.midi) > 400 ? 1.4 : 0.8)) * Math.sin(p.w * i + p.ph);
      out[i0 + i] += v * env;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] += rnd() * 2 * noise;
  return out;
}
