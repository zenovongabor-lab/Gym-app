import './workerShim';
/// <reference lib="webworker" />
import { ChordEngine } from './ChordEngine';
import { LiveNeural, NeuralTranscriber, neuralOptionsFor } from './NeuralTranscriber';
import { PianoLive } from './piano/PianoLive';
import { TranscriptionEngine } from './TranscriptionEngine';
import type { AudioChunk, FromWorker, ToWorker } from './protocol';
import type { TranscriptionEvent } from './events';

let engine: TranscriptionEngine | null = null;
let chords: ChordEngine | null = null;
let mode: 'notes' | 'song' | 'ai' = 'notes';
let neural: NeuralTranscriber | null = null;
let live: LiveNeural | null = null;
const post = (m: FromWorker) => (self as unknown as Worker).postMessage(m);

self.onmessage = (ev: MessageEvent<ToWorker>) => {
  const m = ev.data;
  switch (m.type) {
    case 'init': {
      engine = new TranscriptionEngine(m.sampleRate, (event: TranscriptionEvent) => post({ type: 'event', event }), m.settings);
      // audio arrives straight from the AudioWorklet, never touching the main thread
      chords = new ChordEngine({ sampleRate: m.sampleRate, gateDb: m.settings.gateDb }, (event: TranscriptionEvent) => post({ type: 'event', event }));
      neural = new NeuralTranscriber(m.modelUrl);
      live = new LiveNeural(m.sampleRate, neural, (event) => post({ type: 'event', event }));
      m.port.onmessage = (e: MessageEvent<AudioChunk>) => {
        if (mode === 'song') chords?.push(e.data.d, e.data.s);
        else if (mode === 'ai') live?.push(e.data.d, e.data.s);
        else engine?.push(e.data.d, e.data.s);
      };
      post({ type: 'ready' });
      break;
    }
    case 'aiEngine': {
      if (!live || !neural) break;
      if (m.engine === 'piano') {
        const pl = new PianoLive(m.modelUrl, m.ortBase);
        pl.init().then(() => live?.setTranscriber(pl)).catch((e) => { console.error('piano live unavailable, using general engine', e); live?.setTranscriber(neural!); });
      } else live.setTranscriber(neural);
      break;
    }
    case 'aiConfig': if (neural) neural.opts = neuralOptionsFor(m.sensitivity, m.refine, m.ghosts); break;
    case 'setMode': mode = m.mode; if (mode === 'ai') void neural?.init().catch((e) => console.error('neural init failed', e)); break;
    case 'configure': engine?.configure(m.settings); if (m.settings.gateDb !== undefined) chords?.configure(m.settings.gateDb); break;
    case 'reset': engine?.reset(m.originFrame); chords?.reset(m.originFrame); live?.reset(m.originFrame); break;
    case 'flush': engine?.flush(); chords?.flush(); void (async () => { if (mode === 'ai') await live?.run(true); post({ type: 'flushed' }); })(); break;
    case 'analyzeFile': {
      if (m.engine === 'ai') {
        void (async () => {
          const nn = new NeuralTranscriber(m.modelUrl);
          const notes = await nn.transcribe(m.samples, m.sampleRate, neuralOptionsFor(m.aiSensitivity, m.refine, m.ghosts), (p) => post({ type: 'fileProgress', jobId: m.jobId, progress: p }));
          post({ type: 'fileResult', jobId: m.jobId, notes });
        })().catch((err) => { console.error(err); post({ type: 'fileResult', jobId: m.jobId, notes: [] }); });
        break;
      }
      const out: { midi: number; start: number; end: number; velocity: number }[] = [];
      const open = new Map<number, { midi: number; start: number; velocity: number }>();
      const eng = new TranscriptionEngine(m.sampleRate, (e) => {
        if (e.type === 'noteOn') open.set(e.id, { midi: e.midi, start: e.time, velocity: e.velocity });
        else if (e.type === 'noteUpdate') { const o = open.get(e.id); if (o) o.velocity = e.velocity; }
        else if (e.type === 'noteOff') {
          const o = open.get(e.id);
          if (o && !e.discard) out.push({ ...o, end: e.time, velocity: e.velocity });
          open.delete(e.id);
        }
      }, m.settings);
      eng.reset(0);
      const step = 16384;
      for (let i = 0; i < m.samples.length; i += step) {
        eng.push(m.samples.subarray(i, i + step), i);
        if ((i / step) % 32 === 0) post({ type: 'fileProgress', jobId: m.jobId, progress: i / m.samples.length });
      }
      // let the tail ring out, then close everything
      eng.push(new Float32Array(Math.round(m.sampleRate * 0.5)), m.samples.length);
      eng.flush();
      post({ type: 'fileResult', jobId: m.jobId, notes: out });
      break;
    }
  }
};
