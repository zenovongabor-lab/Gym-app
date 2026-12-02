import { midiToFreq } from '../lib/music';
import type { Note } from '../lib/types';

export type SoundId = 'grand' | 'bright' | 'felt' | 'upright' | 'honky' | 'rhodes' | 'wurli';

interface Preset {
  label: string;
  /** relative amplitudes of harmonics 1..N */
  partials: number[];
  /** extra inharmonic partials [freq ratio, amplitude] (bells) */
  inharm?: [number, number][];
  fm?: { ratio: number; index: number; tau: number };
  attack: number;
  /** decay time-constant in seconds for a midi note */
  tau: (midi: number) => number;
  /** level the note settles to while held (0 = decays away like a piano) */
  sustain: number;
  release: number;
  cutoff0: number; cutoff1: number; cutoffTau: number; // filter as multiples of the fundamental
  detune: number;
  gain: number;
}

const decayPiano = (m: number) => 0.35 + Math.max(0, 108 - m) / 38;
const harm = (n: number, p: number, f?: (h: number) => number) => Array.from({ length: n }, (_, i) => (1 / Math.pow(i + 1, p)) * (f ? f(i + 1) : 1));

export const SOUNDS: Record<SoundId, Preset> = {
  grand: { label: 'Concert grand', partials: harm(23, 1.15, (h) => (h === 2 ? 1.25 : h === 3 ? 1.1 : h > 14 ? 0.5 : 1)), attack: 0.004, tau: decayPiano, sustain: 0, release: 0.07, cutoff0: 18, cutoff1: 2.5, cutoffTau: 0.35, detune: 3.5, gain: 1 },
  bright: { label: 'Bright grand (pop / studio)', partials: harm(30, 0.9), attack: 0.003, tau: (m) => decayPiano(m) * 0.9, sustain: 0, release: 0.06, cutoff0: 30, cutoff1: 8, cutoffTau: 0.6, detune: 4, gain: 1.55 },
  felt: { label: 'Soft felt piano (mellow)', partials: harm(10, 1.9), attack: 0.012, tau: (m) => decayPiano(m) * 1.3, sustain: 0, release: 0.12, cutoff0: 5, cutoff1: 1.6, cutoffTau: 0.3, detune: 2, gain: 0.74 },
  upright: { label: 'Upright piano', partials: harm(14, 1.6), attack: 0.006, tau: (m) => decayPiano(m) * 0.7, sustain: 0, release: 0.09, cutoff0: 8, cutoff1: 2, cutoffTau: 0.25, detune: 5, gain: 1.0 },
  honky: { label: 'Honky-tonk (saloon)', partials: harm(24, 1.0, (h) => (h % 2 === 0 ? 1.15 : 1)), attack: 0.003, tau: (m) => decayPiano(m) * 0.6, sustain: 0, release: 0.06, cutoff0: 16, cutoff1: 4, cutoffTau: 0.3, detune: 24, gain: 1.55 },
  rhodes: { label: 'Electric piano (Rhodes)', partials: [1], fm: { ratio: 1, index: 2.2, tau: 0.35 }, attack: 0.004, tau: (m) => 0.9 + Math.max(0, 96 - m) / 60, sustain: 0.08, release: 0.12, cutoff0: 14, cutoff1: 9, cutoffTau: 0.5, detune: 0, gain: 1.1 },
  wurli: { label: 'Electric piano (Wurlitzer)', partials: [1], fm: { ratio: 2, index: 3.4, tau: 0.16 }, attack: 0.003, tau: (m) => 0.55 + Math.max(0, 96 - m) / 90, sustain: 0.03, release: 0.09, cutoff0: 20, cutoff1: 7, cutoffTau: 0.25, detune: 0, gain: 1.28 },
};
export const SOUND_LIST = (Object.keys(SOUNDS) as SoundId[]).map((id) => ({ id, label: SOUNDS[id].label }));

let currentSound: SoundId = 'grand';
export const getSound = () => currentSound;
export const setSound = (id: SoundId) => { currentSound = id; };

const waves = new WeakMap<BaseAudioContext, Map<SoundId, PeriodicWave>>();
function waveFor(ctx: BaseAudioContext, id: SoundId): PeriodicWave {
  let m = waves.get(ctx);
  if (!m) waves.set(ctx, (m = new Map()));
  let w = m.get(id);
  if (!w) {
    const parts = SOUNDS[id].partials;
    const real = new Float32Array(parts.length + 1), imag = new Float32Array(parts.length + 1);
    parts.forEach((a, i) => { imag[i + 1] = a; });
    w = ctx.createPeriodicWave(real, imag);
    m.set(id, w);
  }
  return w;
}

export function createMaster(ctx: BaseAudioContext): GainNode {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
  const g = ctx.createGain();
  g.gain.value = 0.9;
  g.connect(comp).connect(ctx.destination);
  return g;
}

/** Schedule one note with the current sound. `when` and `dur` are in seconds on `ctx`'s clock. */
export function scheduleNote(ctx: BaseAudioContext, dest: AudioNode, midi: number, velocity: number, when: number, dur: number, soundId: SoundId = currentSound) {
  const P = SOUNDS[soundId];
  const f = midiToFreq(midi);
  const v = Math.max(0.05, velocity / 127);
  const peak = 0.22 * Math.pow(v, 1.4) * (midi < 40 ? 1.15 : midi > 90 ? 0.8 : 1) * P.gain;
  const filt = ctx.createBiquadFilter();
  filt.type = 'lowpass';
  filt.frequency.setValueAtTime(Math.min(16000, f * (P.cutoff0 * (0.5 + v))), when);
  filt.frequency.setTargetAtTime(Math.min(12000, f * P.cutoff1 + 400), when, P.cutoffTau);
  filt.Q.value = 0.4;
  const g = ctx.createGain();
  filt.connect(g).connect(dest);
  const oscs: OscillatorNode[] = [];
  const add = (o: OscillatorNode, gainValue = 1, target: AudioNode = filt) => {
    if (gainValue === 1) o.connect(target); else { const gg = ctx.createGain(); gg.gain.value = gainValue; o.connect(gg).connect(target); }
    oscs.push(o);
  };
  if (P.fm) {
    const car = ctx.createOscillator(), mod = ctx.createOscillator(), md = ctx.createGain();
    car.frequency.value = f; mod.frequency.value = f * P.fm.ratio;
    md.gain.setValueAtTime(f * P.fm.index * v, when);
    md.gain.setTargetAtTime(f * 0.08, when, P.fm.tau);
    mod.connect(md).connect(car.frequency);
    add(car);
    oscs.push(mod);
  } else {
    const o1 = ctx.createOscillator(); o1.setPeriodicWave(waveFor(ctx, soundId)); o1.frequency.value = f; add(o1);
    if (P.detune) { const o2 = ctx.createOscillator(); o2.setPeriodicWave(waveFor(ctx, soundId)); o2.frequency.value = f; o2.detune.value = P.detune; add(o2, 0.55); }
  }
  for (const [ratio, amp] of P.inharm ?? []) { const o = ctx.createOscillator(); o.frequency.value = f * ratio; add(o, amp); }

  const tau = P.tau(midi);
  const end = when + Math.max(0.05, dur);
  const settle = peak * P.sustain;
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(peak, when + P.attack);
  g.gain.setTargetAtTime(settle, when + P.attack, tau);
  g.gain.cancelScheduledValues(end);
  const level = settle + (peak - settle) * Math.exp(-Math.max(0, end - when - P.attack) / tau);
  g.gain.setValueAtTime(Math.max(Math.min(level, peak), 0.0001), end);
  g.gain.setTargetAtTime(0, end, P.release);
  const stop = end + P.release * 7 + 0.1;
  for (const o of oscs) { o.start(when); o.stop(stop); }
}

export function renderPcm(notes: Note[], bpm: number, sampleRate = 44100): Promise<AudioBuffer> {
  const spb = 60 / bpm;
  const endBeat = notes.reduce((m, n) => Math.max(m, n.start + n.duration), 0);
  const length = Math.ceil((endBeat * spb + 2.5) * sampleRate);
  const off = new OfflineAudioContext(2, Math.max(length, sampleRate), sampleRate);
  const master = createMaster(off);
  for (const n of notes) scheduleNote(off, master, n.midi, n.velocity, n.start * spb, n.duration * spb);
  return off.startRendering();
}

export function encodeWav(buf: AudioBuffer): Blob {
  const ch = buf.numberOfChannels, len = buf.length, sr = buf.sampleRate;
  const out = new DataView(new ArrayBuffer(44 + len * ch * 2));
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); out.setUint32(4, 36 + len * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true);
  out.setUint32(24, sr, true); out.setUint32(28, sr * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true);
  w(36, 'data'); out.setUint32(40, len * ch * 2, true);
  const chans = Array.from({ length: ch }, (_, c) => buf.getChannelData(c));
  let p = 44;
  for (let i = 0; i < len; i++) for (let c = 0; c < ch; c++) {
    const s = Math.max(-1, Math.min(1, chans[c][i]));
    out.setInt16(p, s < 0 ? s * 0x8000 : s * 0x7fff, true); p += 2;
  }
  return new Blob([out], { type: 'audio/wav' });
}
