import { PitchDetector } from './PitchDetector';
import { FFT } from './fft';
import { midiToFreq } from '../lib/music';
import { NoteTracker } from './NoteTracker';
import { DEFAULT_SETTINGS, type EngineSettings, type TranscriptionEvent } from './events';

export const HOP_SIZE = 1024;

/**
 * Streaming transcription engine: push mono PCM in any chunk size, receive note events.
 * Pure TypeScript with no DOM dependencies, so it runs in a Web Worker, in Node tests, or offline on files.
 */
export class TranscriptionEngine {
  private sr: number;
  private settings: EngineSettings;
  private detector!: PitchDetector;
  private tracker!: NoteTracker;
  private ring!: Float32Array;
  private frame!: Float32Array;
  private writePos = 0;
  private filled = 0;
  private hopAcc = 0;
  private samples = 0; // total samples consumed since reset
  private origin = 0;
  private hopDb: number[] = [];
  private recentMaxDb = -120;
  private soundEnd = 0;
  private silentHops = 0;
  private lastOnset = -1;
  private probeFft = new FFT(4096);
  private probeRe = new Float64Array(4096);
  private probeIm = new Float64Array(4096);
  private probeWin = Float64Array.from({ length: 2048 }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 2048));
  private probeMag = new Float64Array(2048);
  private emitFn: (e: TranscriptionEvent) => void;

  constructor(sampleRate: number, emit: (e: TranscriptionEvent) => void, settings: Partial<EngineSettings> = {}) {
    this.sr = sampleRate;
    this.emitFn = emit;
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
    this.build();
  }

  private build() {
    // scale analysis window with sample rate so latency/resolution trade-off stays constant
    let size = this.settings.windowSize;
    const scale = this.sr / 44100;
    while (size < this.settings.windowSize * scale * 0.75) size *= 2;
    this.detector = new PitchDetector({
      sampleRate: this.sr, frameSize: size, sensitivity: this.settings.sensitivity, a4: this.settings.a4,
    });
    this.tracker = new NoteTracker(
      { windowSec: size / this.sr, hopSec: HOP_SIZE / this.sr, gainDb: this.settings.gainDb },
      (e) => this.emitFn(e),
    );
    this.ring = new Float32Array(size);
    this.frame = new Float32Array(size);
    this.writePos = 0; this.filled = 0; this.hopAcc = 0;
    this.hopDb = []; this.recentMaxDb = -120; this.silentHops = 0;
  }

  /** Short (46 ms) spectrum used to follow each sounding note's energy for re-articulation detection. */
  private runProbe() {
    const n = this.frame.length, L = 2048;
    const { probeRe: re, probeIm: im, probeWin: w } = this;
    for (let i = 0; i < L; i++) { re[i] = this.frame[n - L + i] * w[i]; im[i] = 0; }
    for (let i = L; i < 4096; i++) { re[i] = 0; im[i] = 0; }
    this.probeFft.transform(re, im);
    for (let k = 0; k < 2048; k++) this.probeMag[k] = Math.hypot(re[k], im[k]) / L;
  }

  private noteEnergy(midi: number): number {
    const binHz = this.sr / 4096;
    let e = 0;
    for (let h = 1; h <= 3; h++) {
      const k = Math.round((midiToFreq(midi, this.settings.a4) * h) / binHz);
      if (k + 3 >= this.probeMag.length) break;
      let m = 0;
      for (let j = -2; j <= 2; j++) m = Math.max(m, this.probeMag[k + j]);
      e += m * m * (h === 1 ? 1 : 0.3);
    }
    return e;
  }

  get windowSeconds() { return this.ring.length / this.sr; }
  get currentTime() { return (this.samples - this.origin) / this.sr; }

  configure(s: Partial<EngineSettings>) {
    const needRebuild = s.windowSize !== undefined && s.windowSize !== this.settings.windowSize;
    this.settings = { ...this.settings, ...s };
    if (needRebuild) this.build();
    else {
      this.detector.sensitivity = this.settings.sensitivity;
      this.detector.setA4(this.settings.a4);
    }
  }

  /**
   * Begin a new take. Time 0 is `originFrame` (absolute sample index of the stream; defaults to "now").
   * The audio ring buffer is kept, so notes sounding right when Record is pressed are still caught.
   */
  reset(originFrame?: number) {
    this.tracker.reset();
    this.origin = originFrame ?? this.samples;
    this.soundEnd = 0; this.lastOnset = -1;
  }

  flush() { this.tracker.flush(this.currentTime); }

  /** @param startFrame absolute stream index of chunk[0] (keeps the clock locked to the audio device) */
  push(chunk: Float32Array, startFrame?: number) {
    if (startFrame !== undefined) this.samples = startFrame;
    const n = this.ring.length;
    for (let i = 0; i < chunk.length; i++) {
      this.ring[this.writePos] = chunk[i];
      this.writePos = (this.writePos + 1) % n;
      if (this.filled < n) this.filled++;
      this.samples++;
      if (++this.hopAcc === HOP_SIZE) {
        this.hopAcc = 0;
        this.processHop();
      }
    }
  }

  private processHop() {
    const n = this.ring.length;
    // unwrap ring -> frame (oldest first)
    const start = this.writePos;
    this.frame.set(this.ring.subarray(start), 0);
    this.frame.set(this.ring.subarray(0, start), n - start);

    const t = this.currentTime;
    if (t < 0) return; // before the take began
    const hopStart = t - HOP_SIZE / this.sr;

    // --- short-term energy & onset detection (pre-emphasised so bright attacks dominate)
    let e = 0, prev = this.frame[n - HOP_SIZE - 1];
    for (let i = n - HOP_SIZE; i < n; i++) { const d = this.frame[i] - prev * 0.95; e += d * d; prev = this.frame[i]; }
    const hopDb = 10 * Math.log10(e / HOP_SIZE + 1e-14);
    let rms = 0;
    for (let i = n - HOP_SIZE; i < n; i++) rms += this.frame[i] * this.frame[i];
    const rmsDb = 10 * Math.log10(rms / HOP_SIZE + 1e-14);

    let onset: number | null = null;
    if (this.hopDb.length >= 3 && rmsDb > this.settings.gateDb + 3) {
      // rising edge relative to the recent trough (a decaying note never triggers this, a re-strike does)
      const ref = Math.min(...this.hopDb.slice(-3));
      if (hopDb - ref > 5.5 && hopStart - this.lastOnset > 0.06) { onset = Math.max(0, hopStart); this.lastOnset = hopStart; }
    }
    this.hopDb.push(hopDb);
    if (this.hopDb.length > 8) this.hopDb.shift();

    this.recentMaxDb = Math.max(rmsDb, this.recentMaxDb - 0.35); // slow-decaying max (~ -15 dB/s)
    const silentNow = rmsDb < this.settings.gateDb || rmsDb < this.recentMaxDb - 26;
    if (!silentNow) { this.soundEnd = t; this.silentHops = 0; } else this.silentHops++;
    const silent = this.silentHops >= 2;

    if (this.filled < n) return; // need a full window

    const prior = new Set<number>(this.tracker.active.keys());
    const dets = silent ? [] : this.detector.detect(this.frame, prior);
    if (!silent) this.runProbe();
    this.tracker.update(t, dets, onset, silent, this.soundEnd, (m) => this.noteEnergy(m));

    const active: { midi: number; velocity: number }[] = [];
    for (const a of this.tracker.active.values()) active.push({ midi: a.midi, velocity: a.velocity });
    this.emitFn({ type: 'frame', time: t, active, levelDb: rmsDb, onset: onset !== null });
  }
}
