import type { EngineSettings, TranscriptionEvent } from './events';

export type ToWorker =
  | { type: 'init'; sampleRate: number; settings: EngineSettings; port: MessagePort; modelUrl: string }
  | { type: 'aiConfig'; sensitivity: number; refine: boolean; ghosts: boolean }
  | { type: 'aiEngine'; engine: 'general' | 'piano'; modelUrl: string; ortBase: string }
  | { type: 'setMode'; mode: 'notes' | 'song' | 'ai' }
  | { type: 'configure'; settings: Partial<EngineSettings> }
  | { type: 'reset'; originFrame: number }
  | { type: 'flush' }
  | { type: 'analyzeFile'; jobId: number; samples: Float32Array; sampleRate: number; settings: EngineSettings; engine: 'dsp' | 'ai'; modelUrl: string; aiSensitivity: number; refine: boolean; ghosts: boolean };

export type FromWorker =
  | { type: 'ready' }
  | { type: 'event'; event: TranscriptionEvent }
  | { type: 'flushed' }
  | { type: 'fileProgress'; jobId: number; progress: number }
  | { type: 'fileResult'; jobId: number; notes: { midi: number; start: number; end: number; velocity: number }[] };

/** Message the AudioWorklet sends to the worker over the dedicated MessagePort. */
export interface AudioChunk { s: number; d: Float32Array; }
