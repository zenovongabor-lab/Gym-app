import { midiToFreq } from '../lib/music';
import type { Note } from '../lib/types';

const waves = new WeakMap<BaseAudioContext, PeriodicWave>();

/** Additive piano-ish timbre: decaying partial series with slight even-partial emphasis. */
function pianoWave(ctx: BaseAudioContext): PeriodicWave {
  let w = waves.get(ctx);
  if (!w) {
    const N = 24;
    const real = new Float32Array(N), imag = new Float32Array(N);
    for (let h = 1; h < N; h++) imag[h] = (1 / Math.pow(h, 1.15)) * (h === 2 ? 1.25 : h === 3 ? 1.1 : 1) * (h > 14 ? 0.5 : 1);
    w = ctx.createPeriodicWave(real, imag);
    waves.set(ctx, w);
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

/** Schedule one note. `when` and `dur` are in seconds on `ctx`'s clock. */
export function scheduleNote(ctx: BaseAudioContext, dest: AudioNode, midi: number, velocity: number, when: number, dur: number) {
  const f = midiToFreq(midi);
  const v = Math.max(0.05, velocity / 127);
  const peak = 0.22 * Math.pow(v, 1.4) * (midi < 40 ? 1.15 : midi > 90 ? 0.8 : 1);
  const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
  o1.setPeriodicWave(pianoWave(ctx)); o2.setPeriodicWave(pianoWave(ctx));
  o1.frequency.value = f; o2.frequency.value = f; o2.detune.value = 3.5;
  const filt = ctx.createBiquadFilter();
  filt.type = 'lowpass';
  filt.frequency.setValueAtTime(Math.min(16000, f * (4 + 14 * v)), when);
  filt.frequency.setTargetAtTime(Math.min(9000, f * 2.5 + 400), when, 0.35); // brightness decays like a struck string
  filt.Q.value = 0.4;
  const g = ctx.createGain();
  const mix2 = ctx.createGain();
  mix2.gain.value = 0.45;
  o1.connect(filt); o2.connect(mix2).connect(filt);
  filt.connect(g).connect(dest);

  const tau = 0.35 + Math.max(0, 108 - midi) / 38; // low strings ring longer
  const end = when + Math.max(0.05, dur);
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(peak, when + 0.004);
  g.gain.setTargetAtTime(peak * 0.0, when + 0.004, tau);
  // damper: fast release at note end
  g.gain.cancelScheduledValues(end);
  const levelAtEnd = peak * Math.exp(-(end - when - 0.004) / tau);
  g.gain.setValueAtTime(Math.max(levelAtEnd, 0.0001), end);
  g.gain.setTargetAtTime(0, end, 0.07);
  const stop = end + 0.5;
  o1.start(when); o2.start(when);
  o1.stop(stop); o2.stop(stop);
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
