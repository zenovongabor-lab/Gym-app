import * as tf from '@tensorflow/tfjs';
import { BasicPitch, noteFramesToTime, outputToNotesPoly } from '@spotify/basic-pitch';
import { refineOnsets, suppressHarmonicGhosts } from './postprocess';

/**
 * Neural polyphonic transcription (Spotify Basic Pitch, Apache-2.0) – handles mixed audio, voice and instruments,
 * unlike the signal-processing DSP engine which assumes a single harmonic instrument.
 * The model runs at 22.05 kHz; results are note events with onset, duration and amplitude.
 */
export interface NeuralNote { midi: number; start: number; end: number; velocity: number; }
/** anything that turns audio into notes (general model or piano specialist) */
export interface NoteTranscriber { transcribe(audio: Float32Array, sr: number): Promise<NeuralNote[]>; backend: string; }

const MODEL_SR = 22050;

export function resampleTo22k(x: Float32Array, sr: number): Float32Array {
  if (sr === MODEL_SR) return x;
  const r = sr / MODEL_SR;
  const n = Math.floor(x.length / r);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    // box filter over the source span (cheap anti-alias), linear weights at the edges
    const a = i * r, b = a + r;
    let s = 0, w = 0;
    for (let k = Math.floor(a); k < Math.ceil(b) && k < x.length; k++) {
      const wt = Math.min(k + 1, b) - Math.max(k, a);
      s += x[k] * wt; w += wt;
    }
    out[i] = w ? s / w : 0;
  }
  return out;
}

export interface NeuralOptions { onset?: number; frame?: number; minLenFrames?: number; minAmp?: number; refine?: boolean; ghosts?: boolean; }

/** 0 = strict (few false notes) … 1 = detect everything (many false notes). */
export function neuralOptionsFor(sensitivity: number, refine = true, ghosts = true): Required<NeuralOptions> {
  const s = Math.max(0, Math.min(1, sensitivity));
  return { onset: 0.7 - 0.5 * s, frame: 0.45 - 0.3 * s, minLenFrames: Math.round(10 - 5 * s), minAmp: 0.5 - 0.4 * s, refine, ghosts };
}

export class NeuralTranscriber implements NoteTranscriber {
  private bp: BasicPitch | null = null;
  backend = 'none';
  opts: NeuralOptions = neuralOptionsFor(0.65);
  constructor(private modelUrl: string) {}

  async init() {
    if (this.bp) return;
    for (const b of ['webgl', 'cpu']) {
      try { if (await tf.setBackend(b)) { await tf.ready(); this.backend = b; break; } } catch { /* try next */ }
    }
    this.bp = new BasicPitch(this.modelUrl);
  }

  /** @param audio mono PCM at `sr` Hz. Note times are seconds from the start of `audio`. */
  async transcribe(audio: Float32Array, sr: number, opts: NeuralOptions = this.opts, progress?: (p: number) => void): Promise<NeuralNote[]> {
    await this.init();
    const pcm = resampleTo22k(audio, sr);
    if (pcm.length < MODEL_SR * 0.5) return [];
    let frames: number[][] = [], onsets: number[][] = [];
    // the model reports in batches: accumulate them all
    await this.bp!.evaluateModel(pcm, (f, o) => { frames = frames.concat(f); onsets = onsets.concat(o); }, (p) => progress?.(p));
    const events = outputToNotesPoly(frames, onsets, opts.onset ?? 0.5, opts.frame ?? 0.35, opts.minLenFrames ?? 8, true, null, null, true);
    const raw = noteFramesToTime(events).filter((n) => n.amplitude >= (opts.minAmp ?? 0.45) && n.pitchMidi >= 28 && n.pitchMidi <= 100).map((n) => ({
      midi: n.pitchMidi, start: n.startTimeSeconds, end: n.startTimeSeconds + n.durationSeconds,
      velocity: Math.max(1, Math.min(127, Math.round(28 + n.amplitude * 120))),
    }));
    // 1) put every start on the real attack in the audio, 2) drop overtones that were reported as notes
    const timed = (opts.refine ?? true) ? refineOnsets(raw, pcm, MODEL_SR) : raw;
    return (opts.ghosts ?? true) ? suppressHarmonicGhosts(timed) : timed;
  }
}

/**
 * Live wrapper: keeps the last 30 s of the stream and, every ~1.5 s (or as fast as the machine allows), transcribes everything not yet committed.
 * Notes whose onset is older than the "stability margin" are final and are emitted exactly once.
 * Latency is therefore ≈ 2–3 s behind the audio – the price of neural accuracy.
 */
export class LiveNeural {
  private buf: Float32Array;
  private endFrame = 0; // absolute frame index just after the newest buffered sample
  private origin = 0;
  private committedUntil = 0; // seconds (take time)
  private running = false;
  private sinceRun = 0;
  private nextId = 1;

  constructor(private sr: number, private nn: NoteTranscriber, private emit: (e: { type: 'noteOn'; id: number; midi: number; velocity: number; time: number } | { type: 'noteOff'; id: number; midi: number; time: number; velocity: number }) => void, windowSec = 30, private marginSec = 2.2) {
    this.buf = new Float32Array(Math.round(sr * windowSec));
  }

  private active = false;
  setTranscriber(t: NoteTranscriber) { this.nn = t; }

  reset(originFrame: number) { this.origin = originFrame; this.committedUntil = 0; this.active = true; this.sinceRun = 0; }

  push(chunk: Float32Array, startFrame: number) {
    const n = this.buf.length;
    if (chunk.length >= n) this.buf.set(chunk.subarray(chunk.length - n));
    else { this.buf.copyWithin(0, chunk.length); this.buf.set(chunk, n - chunk.length); }
    this.endFrame = startFrame + chunk.length;
    this.sinceRun += chunk.length;
    if (this.active && this.sinceRun >= this.sr * 1.5) void this.run(false);
  }

  private current: Promise<void> = Promise.resolve();

  /** @param final true when the take ended: waits for any running pass, then commits everything that is left. */
  async run(final: boolean): Promise<void> {
    if (final) this.active = false; // take is over: stop scheduling background passes
    if (this.running) {
      if (!final) return;
      await this.current; // a pass is in flight: let it finish, then do the final one
      return this.run(true);
    }
    this.running = true; this.sinceRun = 0;
    this.current = this.pass(final).finally(() => { this.running = false; });
    await this.current;
  }

  private async pass(final: boolean) {
    const windowStartFrame = this.endFrame - this.buf.length;
    // resume where the previous pass stopped (1.5 s overlap for context) so a slow machine lags instead of losing audio
    const resumeFrame = this.origin + Math.max(0, this.committedUntil - 1.5) * this.sr;
    const startOffset = Math.max(0, Math.round(resumeFrame - windowStartFrame));
    const audio = this.buf.slice(startOffset);
    const winStartSec = (windowStartFrame + startOffset - this.origin) / this.sr;
    const t0 = Date.now();
    const notes = await this.nn.transcribe(audio, this.sr);
    console.log(`[AI] pass final=${final} audio=${(audio.length / this.sr).toFixed(1)}s winStart=${winStartSec.toFixed(1)} notes=${notes.length} took=${Date.now() - t0}ms committedUntil=${this.committedUntil.toFixed(1)} backend=${this.nn.backend}`);
    const winEndSec = (this.endFrame - this.origin) / this.sr;
    const limit = final ? Infinity : winEndSec - this.marginSec;
    for (const n of notes.sort((a, b) => a.start - b.start)) {
      const start = n.start + winStartSec, end = n.end + winStartSec;
      if (start < this.committedUntil - 1e-6 || start >= limit || start < 0) continue;
      const id = this.nextId++;
      this.emit({ type: 'noteOn', id, midi: n.midi, velocity: n.velocity, time: start });
      this.emit({ type: 'noteOff', id, midi: n.midi, velocity: n.velocity, time: Math.min(end, winEndSec) });
    }
    this.committedUntil = final ? winEndSec : Math.max(this.committedUntil, Math.min(limit, winEndSec));
  }
}
