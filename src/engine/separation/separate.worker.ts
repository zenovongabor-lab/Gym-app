/// <reference lib="webworker" />
import type * as OrtTypes from 'onnxruntime-web';
import { separateVocals } from './mdx';

export type SepIn = { type: 'separate'; pcm: Float32Array; modelUrl: string; ortBase: string; provider: 'webgpu' | 'wasm' };
export type SepOut =
  | { type: 'progress'; p: number; stage: string }
  | { type: 'done'; vocals: Float32Array; instrumental: Float32Array; provider: string }
  | { type: 'error'; message: string };

const post = (m: SepOut, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);

self.onmessage = async (e: MessageEvent<SepIn>) => {
  const { pcm, modelUrl, ortBase, provider: want } = e.data;
  try {
    post({ type: 'progress', p: 0, stage: 'Loading separation model' });
    // one runtime flavour per worker: loading both in one worker makes their WASM initialisation collide
    const ort: typeof OrtTypes = want === 'webgpu' ? await import('onnxruntime-web/webgpu') : await import('onnxruntime-web/wasm');
    ort.env.wasm.wasmPaths = ortBase;
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1)) : 1;
    const res = await fetch(modelUrl);
    if (!res.ok) throw new Error('The vocal-separation model is missing from this build.');
    const bytes = new Uint8Array(await res.arrayBuffer());
    console.log('[sep] model bytes', bytes.length, 'isolated', self.crossOriginIsolated, 'threads', ort.env.wasm.numThreads);
    post({ type: 'progress', p: 0, stage: 'Starting neural runtime' });
    let session: OrtTypes.InferenceSession | null = null;
    const provider = want;
    try {
      session = await Promise.race([
        ort.InferenceSession.create(bytes, { executionProviders: [want], graphOptimizationLevel: 'all' }),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`${want} start timed out`)), want === 'webgpu' ? 25000 : 180000)),
      ]);
      console.log('[sep] provider', want);
    } catch (err) { throw new Error(`${want}: ${err instanceof Error ? err.message : err}`); }
    if (!session) throw new Error('Could not start the neural runtime.');
    const s = session;
    const [vocals] = await separateVocals(pcm, pcm, async (x, dims) => {
      const out = await s.run({ input: new ort.Tensor('float32', x, dims) });
      return (out.output.data as Float32Array).slice();
    }, (p) => post({ type: 'progress', p, stage: `Separating voice from music (${provider})` }));
    const instrumental = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) instrumental[i] = pcm[i] - vocals[i];
    post({ type: 'done', vocals, instrumental, provider }, [vocals.buffer, instrumental.buffer]);
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
