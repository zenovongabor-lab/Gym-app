import { Emitter, DEFAULT_SETTINGS, type EngineSettings, type TranscriptionEvent } from './events';
import type { FromWorker, ToWorker } from './protocol';
import type { ChannelMode } from '../store/audio';

export interface AudioEngineEvents extends Record<string, unknown> {
  level: { peakDb: number; rmsDb: number; channels: number };
  transcription: TranscriptionEvent;
  status: { state: 'off' | 'starting' | 'listening' | 'error'; message?: string };
  devices: { id: string; label: string }[];
  flushed: undefined;
  fileProgress: { jobId: number; progress: number };
  fileResult: { jobId: number; notes: { midi: number; start: number; end: number; velocity: number }[] };
}

/**
 * Main-thread facade over the audio pipeline:
 *   getUserMedia -> MediaStreamSource -> AudioWorklet (capture) ==port==> Web Worker (TranscriptionEngine)
 * UI code only talks to the typed event emitter below; DSP never runs on the main thread.
 */
export class AudioEngine {
  readonly events = new Emitter<AudioEngineEvents>();
  ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private node: AudioWorkletNode | null = null;
  private sink: GainNode | null = null;
  private worker: Worker | null = null;
  private recorder: MediaRecorder | null = null;
  private recChunks: Blob[] = [];
  private settings: EngineSettings = DEFAULT_SETTINGS;
  private channelMode: ChannelMode = 'mix';
  private jobId = 0;

  get sampleRate() { return this.ctx?.sampleRate ?? 44100; }
  get listening() { return !!this.stream; }

  /** The shared AudioContext (also used for playback). Must be created from a user gesture. */
  ensureContext(): AudioContext {
    if (!this.ctx) this.ctx = new AudioContext({ latencyHint: 'interactive' });
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  async listDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const all = await navigator.mediaDevices.enumerateDevices();
    const inputs = all.filter((d) => d.kind === 'audioinput').map((d, i) => ({ id: d.deviceId, label: d.label || `Input ${i + 1}` }));
    this.events.emit('devices', inputs);
    return inputs;
  }

  private mode: 'notes' | 'song' | 'ai' = 'notes';
  private modelUrl() { return new URL(`${import.meta.env.BASE_URL}models/basic-pitch/model.json`, document.baseURI).href; }
  setMode(mode: 'notes' | 'song' | 'ai') { this.mode = mode; this.post({ type: 'setMode', mode }); }

  /** Capture a browser tab / system audio (e.g. Spotify) via screen-share. The audio stays on the user's headphones. */
  async startDisplay() {
    if (this.stream) await this.stop();
    this.events.emit('status', { state: 'starting' });
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('Tab / system audio capture is not supported in this browser (use Chrome or Edge).');
      const display = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } as MediaTrackConstraints,
      });
      if (display.getAudioTracks().length === 0) {
        display.getTracks().forEach((t) => t.stop());
        throw new Error('No audio was shared. In the picker choose the Spotify tab (or Entire screen) and tick “Also share tab audio” / “Share system audio”.');
      }
      display.getVideoTracks().forEach((t) => t.addEventListener('ended', () => void this.stop()));
      await this.connect(display);
    } catch (err) {
      await this.stop(true);
      const message = err instanceof Error ? (err.name === 'NotAllowedError' ? 'Capture was cancelled or denied.' : err.message) : String(err);
      this.events.emit('status', { state: 'error', message });
    }
  }

  async start(deviceId?: string) {
    if (this.stream) await this.stop();
    this.events.emit('status', { state: 'starting' });
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone access is not available in this browser (HTTPS required).');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          // raw signal: browser DSP would smear transients and colour the harmonics we analyse
          echoCancellation: false, noiseSuppression: false, autoGainControl: false,
          channelCount: { ideal: 2 },
        },
      });
      await this.connect(stream);
      await this.listDevices(); // labels are only populated after permission is granted
    } catch (err) {
      await this.stop(true);
      const message = err instanceof Error ? (err.name === 'NotAllowedError' ? 'Microphone permission was denied.' : err.message) : String(err);
      this.events.emit('status', { state: 'error', message });
    }
  }

  private async connect(stream: MediaStream) {
    {
      const ctx = this.ensureContext();
      this.stream = stream;
      await ctx.audioWorklet.addModule(`${import.meta.env.BASE_URL}capture-worklet.js`);
      this.worker = new Worker(new URL('./transcriber.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<FromWorker>) => this.onWorker(e.data);
      const channel = new MessageChannel();
      this.post({ type: 'init', sampleRate: ctx.sampleRate, settings: this.settings, port: channel.port1, modelUrl: this.modelUrl() }, [channel.port1]);

      this.node = new AudioWorkletNode(ctx, 'capture-processor', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, channelCountMode: 'explicit' });
      this.node.port.postMessage({ type: 'port', port: channel.port2 }, [channel.port2]);
      this.node.port.postMessage({ type: 'mode', mode: this.channelMode });
      this.node.port.onmessage = (e) => {
        if (e.data.type === 'level') {
          const toDb = (v: number) => 20 * Math.log10(Math.max(v, 1e-6));
          this.events.emit('level', { peakDb: toDb(e.data.peak), rmsDb: toDb(e.data.rms), channels: e.data.channels });
        }
      };
      this.source = ctx.createMediaStreamSource(this.stream);
      this.source.connect(this.node);
      // keep the graph pulled without audible feedback
      this.sink = ctx.createGain();
      this.sink.gain.value = 0;
      this.node.connect(this.sink).connect(ctx.destination);
      this.stream.getAudioTracks()[0].addEventListener('ended', () => void this.stop());
      this.worker.postMessage({ type: 'setMode', mode: this.mode } satisfies ToWorker);
      this.worker.postMessage({ type: 'aiConfig', sensitivity: this.aiSensitivity } satisfies ToWorker);
      this.events.emit('status', { state: 'listening' });
    }
  }

  async stop(silent = false) {
    this.recorder?.state === 'recording' && this.recorder.stop();
    this.source?.disconnect(); this.node?.disconnect(); this.sink?.disconnect();
    this.node?.port.close();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.worker?.terminate();
    this.source = null; this.node = null; this.sink = null; this.stream = null; this.worker = null;
    if (!silent) this.events.emit('status', { state: 'off' });
  }

  setChannelMode(mode: ChannelMode) {
    this.channelMode = mode;
    this.node?.port.postMessage({ type: 'mode', mode });
  }

  aiSensitivity = 0.65;
  setAiSensitivity(v: number) { this.aiSensitivity = v; this.post({ type: 'aiConfig', sensitivity: v }); }

  configure(s: Partial<EngineSettings>) {
    this.settings = { ...this.settings, ...s };
    this.post({ type: 'configure', settings: s });
  }

  // --------------------------------------------------------------- takes
  /** Start a take at the current audio-clock instant. Returns the AudioContext time of time-zero. */
  beginTake(): number {
    const ctx = this.ensureContext();
    const t0 = ctx.currentTime;
    this.post({ type: 'reset', originFrame: Math.round(t0 * ctx.sampleRate) });
    this.recChunks = [];
    try {
      if (this.stream && typeof MediaRecorder !== 'undefined') {
        this.recorder = new MediaRecorder(new MediaStream(this.stream.getAudioTracks()));
        this.recorder.ondataavailable = (e) => e.data.size && this.recChunks.push(e.data);
        this.recorder.start(250);
      }
    } catch { this.recorder = null; }
    return t0;
  }

  /** Close open notes and finish the audio recording. */
  endTake(): Promise<Blob | null> {
    this.post({ type: 'flush' });
    const rec = this.recorder;
    this.recorder = null;
    if (!rec || rec.state === 'inactive') return Promise.resolve(null);
    return new Promise((resolve) => {
      rec.onstop = () => resolve(this.recChunks.length ? new Blob(this.recChunks, { type: rec.mimeType || 'audio/webm' }) : null);
      rec.stop();
    });
  }

  // --------------------------------------------------------------- offline file analysis
  async analyseFile(file: File, engine: 'dsp' | 'ai' = 'ai'): Promise<number> {
    const ctx = this.ensureContext();
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    const mono = new Float32Array(buf.length);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < mono.length; i++) mono[i] += d[i] / buf.numberOfChannels;
    }
    const worker = this.worker ?? new Worker(new URL('./transcriber.worker.ts', import.meta.url), { type: 'module' });
    if (!this.worker) { // standalone worker just for this job
      worker.onmessage = (e: MessageEvent<FromWorker>) => { this.onWorker(e.data); if (e.data.type === 'fileResult') worker.terminate(); };
    }
    const jobId = ++this.jobId;
    const msg: ToWorker = { type: 'analyzeFile', jobId, samples: mono, sampleRate: buf.sampleRate, settings: this.settings, engine, modelUrl: this.modelUrl(), aiSensitivity: this.aiSensitivity };
    worker.postMessage(msg, [mono.buffer]);
    return jobId;
  }

  private post(m: ToWorker, transfer: Transferable[] = []) { this.worker?.postMessage(m, transfer); }

  private onWorker(m: FromWorker) {
    switch (m.type) {
      case 'event':
        this.events.emit('transcription', m.event);
        break;
      case 'flushed': this.events.emit('flushed', undefined); break;
      case 'fileProgress': this.events.emit('fileProgress', { jobId: m.jobId, progress: m.progress }); break;
      case 'fileResult': this.events.emit('fileResult', { jobId: m.jobId, notes: m.notes }); break;
    }
  }
}

export const audioEngine = new AudioEngine();
