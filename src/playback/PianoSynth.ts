import { midiToFreq } from '../lib/music';
import type { Note } from '../lib/types';

type SynthId = 'grand' | 'bright' | 'felt' | 'upright' | 'honky' | 'rhodes' | 'wurli';
type SampledId = 'concert' | 'brightgrand' | 'mellow' | 'upright2' | 'saloon';
export type SoundId = SynthId | SampledId;

interface Preset {
  label: string;
  /** false = internal fallback synth, not shown in the picker */
  listed?: boolean;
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

export const SOUNDS: Record<SynthId, Preset> = {
  grand: { listed: false, label: 'Concert grand', partials: harm(23, 1.15, (h) => (h === 2 ? 1.25 : h === 3 ? 1.1 : h > 14 ? 0.5 : 1)), attack: 0.004, tau: decayPiano, sustain: 0, release: 0.07, cutoff0: 18, cutoff1: 2.5, cutoffTau: 0.35, detune: 3.5, gain: 1 },
  bright: { listed: false, label: 'Bright grand (pop / studio)', partials: harm(30, 0.9), attack: 0.003, tau: (m) => decayPiano(m) * 0.9, sustain: 0, release: 0.06, cutoff0: 30, cutoff1: 8, cutoffTau: 0.6, detune: 4, gain: 1.55 },
  felt: { listed: false, label: 'Soft felt piano (mellow)', partials: harm(10, 1.9), attack: 0.012, tau: (m) => decayPiano(m) * 1.3, sustain: 0, release: 0.12, cutoff0: 5, cutoff1: 1.6, cutoffTau: 0.3, detune: 2, gain: 0.74 },
  upright: { listed: false, label: 'Upright piano', partials: harm(14, 1.6), attack: 0.006, tau: (m) => decayPiano(m) * 0.7, sustain: 0, release: 0.09, cutoff0: 8, cutoff1: 2, cutoffTau: 0.25, detune: 5, gain: 1.0 },
  honky: { listed: false, label: 'Honky-tonk (saloon)', partials: harm(24, 1.0, (h) => (h % 2 === 0 ? 1.15 : 1)), attack: 0.003, tau: (m) => decayPiano(m) * 0.6, sustain: 0, release: 0.06, cutoff0: 16, cutoff1: 4, cutoffTau: 0.3, detune: 24, gain: 1.55 },
  rhodes: { label: 'Electric piano (Rhodes)', partials: [1], fm: { ratio: 1, index: 2.2, tau: 0.35 }, attack: 0.004, tau: (m) => 0.9 + Math.max(0, 96 - m) / 60, sustain: 0.08, release: 0.12, cutoff0: 14, cutoff1: 9, cutoffTau: 0.5, detune: 0, gain: 1.1 },
  wurli: { label: 'Electric piano (Wurlitzer)', partials: [1], fm: { ratio: 2, index: 3.4, tau: 0.16 }, attack: 0.003, tau: (m) => 0.55 + Math.max(0, 96 - m) / 90, sustain: 0.03, release: 0.09, cutoff0: 20, cutoff1: 7, cutoffTau: 0.25, detune: 0, gain: 1.28 },
};


/** Recorded-piano variants (Salamander Grand Piano, Yamaha C5, CC-BY 3.0, Alexander Holm). Tone shaping is applied on top of the real samples. */
interface Sampled { label: string; shelfDb: number; lowpass: number; detunes: number[]; tau: number; attack: number; release: number; gain: number; }
export const SAMPLED: Record<SampledId, Sampled> = {
  concert: { label: 'Concert grand — real recording (Yamaha C5)', shelfDb: 0, lowpass: 20000, detunes: [0], tau: 0, attack: 0, release: 0.22, gain: 1 },
  brightgrand: { label: 'Bright grand — studio / pop', shelfDb: 6, lowpass: 20000, detunes: [0], tau: 0, attack: 0, release: 0.16, gain: 0.95 },
  mellow: { label: 'Soft felt piano — mellow', shelfDb: -4, lowpass: 3200, detunes: [0], tau: 0, attack: 0.004, release: 0.3, gain: 1.0 },
  upright2: { label: 'Upright piano — intimate', shelfDb: -2, lowpass: 5200, detunes: [0], tau: 2.6, attack: 0, release: 0.12, gain: 1.05 },
  saloon: { label: 'Honky-tonk (saloon)', shelfDb: 3, lowpass: 9000, detunes: [-22, 18], tau: 3.2, attack: 0, release: 0.1, gain: 1.35 },
};
const isSampled = (id: SoundId): id is SampledId => id in SAMPLED;
const synthEntries = (Object.keys(SOUNDS) as SynthId[]).filter((id) => SOUNDS[id].listed !== false).map((id) => ({ id: id as SoundId, label: SOUNDS[id].label }));
const sampledEntries = (Object.keys(SAMPLED) as SampledId[]).map((id) => ({ id: id as SoundId, label: SAMPLED[id].label }));
export const SOUND_LIST: { id: SoundId; label: string }[] = [...sampledEntries, ...synthEntries];
export const SOUND_LABEL = (id: SoundId) => (isSampled(id) ? SAMPLED[id].label : SOUNDS[id].label);

// ---- sample loading (decoded once, independent of any AudioContext) ----
const SAMPLE_FILES = ['A0', 'C1', 'Ds1', 'Fs1', 'A1', 'C2', 'Ds2', 'Fs2', 'A2', 'C3', 'Ds3', 'Fs3', 'A3', 'C4', 'Ds4', 'Fs4', 'A4', 'C5', 'Ds5', 'Fs5', 'A5', 'C6', 'Ds6', 'Fs6', 'A6', 'C7', 'Ds7', 'Fs7', 'A7', 'C8'];
const NOTE_IDX: Record<string, number> = { C: 0, Ds: 3, Fs: 6, A: 9 };
const sampleMidi = (name: string) => 12 * (parseInt(name.slice(-1), 10) + 1) + NOTE_IDX[name.slice(0, -1)];
const sampleBuffers = new Map<number, AudioBuffer>();
let loading: Promise<void> | null = null;

export function loadSamples(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    const dec = new OfflineAudioContext(2, 44100, 44100);
    const base = `${import.meta.env.BASE_URL}samples/salamander/`;
    await Promise.all(SAMPLE_FILES.map(async (n) => {
      try {
        const r = await fetch(`${base}${n}.mp3`);
        if (!r.ok) return;
        sampleBuffers.set(sampleMidi(n), await dec.decodeAudioData(await r.arrayBuffer()));
      } catch { /* a missing sample just falls back to the synth */ }
    }));
  })();
  return loading;
}

function scheduleSampled(ctx: BaseAudioContext, dest: AudioNode, P: Sampled, midi: number, velocity: number, when: number, dur: number): boolean {
  if (sampleBuffers.size < 20) return false;
  let best = -1, bestD = 99;
  for (const m of sampleBuffers.keys()) { const d = Math.abs(m - midi); if (d < bestD) { bestD = d; best = m; } }
  const buf = sampleBuffers.get(best)!;
  const v = Math.max(0.05, velocity / 127);
  const end = when + Math.max(0.05, dur);
  const out = ctx.createGain();
  // the recording is a single dynamic layer, so shape loudness and brightness the way a real piano responds to touch
  const level = 2.1 * P.gain * (0.12 + 0.95 * Math.pow(v, 1.6));
  out.gain.setValueAtTime(P.attack > 0 ? 0 : level, when);
  if (P.attack > 0) out.gain.linearRampToValueAtTime(level, when + P.attack);
  if (P.tau > 0) out.gain.setTargetAtTime(level * 0.12, when + P.attack, P.tau);
  const levelAtEnd = P.tau > 0 ? 0.12 * level + 0.88 * level * Math.exp(-(end - when) / P.tau) : level;
  out.gain.cancelScheduledValues(end);
  out.gain.setValueAtTime(levelAtEnd, end);
  out.gain.setTargetAtTime(0, end, P.release);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
  lp.frequency.value = Math.min(P.lowpass, 1800 + 22000 * Math.pow(v, 1.3));
  lp.Q.value = 0.5;
  const shelf = ctx.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 2500; shelf.gain.value = P.shelfDb;
  lp.connect(shelf).connect(out).connect(dest);
  const rate = Math.pow(2, (midi - best) / 12);
  for (const cents of P.detunes) {
    const src = ctx.createBufferSource();
    src.buffer = buf; src.playbackRate.value = rate; src.detune.value = cents;
    if (P.detunes.length > 1) { const g = ctx.createGain(); g.gain.value = 0.6; src.connect(g).connect(lp); } else src.connect(lp);
    src.start(when);
    src.stop(end + P.release * 7 + 0.1);
  }
  return true;
}

let currentSound: SoundId = 'concert';
export const getSound = () => currentSound;
export const setSound = (id: SoundId) => { currentSound = id; };

const waves = new WeakMap<BaseAudioContext, Map<SynthId, PeriodicWave>>();
function waveFor(ctx: BaseAudioContext, id: SynthId): PeriodicWave {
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
  if (isSampled(soundId) && scheduleSampled(ctx, dest, SAMPLED[soundId], midi, velocity, when, dur)) return;
  const synthId: SynthId = isSampled(soundId) ? 'grand' : soundId; // fallback while samples are still loading
  const P = SOUNDS[synthId];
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
    const o1 = ctx.createOscillator(); o1.setPeriodicWave(waveFor(ctx, synthId)); o1.frequency.value = f; add(o1);
    if (P.detune) { const o2 = ctx.createOscillator(); o2.setPeriodicWave(waveFor(ctx, synthId)); o2.frequency.value = f; o2.detune.value = P.detune; add(o2, 0.55); }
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

export async function renderPcm(notes: Note[], bpm: number, sampleRate = 44100): Promise<AudioBuffer> {
  await loadSamples();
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
