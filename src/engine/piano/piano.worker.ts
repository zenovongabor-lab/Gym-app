/// <reference lib="webworker" />
import type * as OrtTypes from 'onnxruntime-web';
import { transcribePiano, type PianoNote, type PianoOptions } from './PianoTranscriber';

export type PianoIn = { type: 'transcribe'; pcm16k: Float32Array; modelUrl: string; ortBase: string; opts?: PianoOptions };
export type PianoOut =
  | { type: 'progress'; p: number; stage: string }
  | { type: 'done'; notes: PianoNote[] }
  | { type: 'error'; message: string };
const post = (m: PianoOut) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (e: MessageEvent<PianoIn>) => {
  const { pcm16k, modelUrl, ortBase, opts } = e.data;
  try {
    post({ type: 'progress', p: 0, stage: 'Loading piano model' });
    const ort: typeof OrtTypes = await import('onnxruntime-web/wasm');
    ort.env.wasm.wasmPaths = ortBase;
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1)) : 1;
    const res = await fetch(modelUrl);
    if (!res.ok) throw new Error('The piano model is not part of this build.');
    const bytes = new Uint8Array(await res.arrayBuffer());
    // the runtime's graph optimiser runs out of memory on this model in WebAssembly; the model is already exported optimised
    const session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'disabled' });
    const notes = await transcribePiano(pcm16k, async (seg) => {
      const o = await session.run({ audio: new ort.Tensor('float32', seg.slice(), [1, seg.length]) });
      return { onset: (o.onset.data as Float32Array).slice(), offset: (o.offset.data as Float32Array).slice(), frame: (o.frame.data as Float32Array).slice(), velocity: (o.velocity.data as Float32Array).slice() };
    }, (p) => post({ type: 'progress', p, stage: 'Transcribing piano' }), opts);
    post({ type: 'done', notes });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
