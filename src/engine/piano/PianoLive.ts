import type * as OrtTypes from 'onnxruntime-web';
import { transcribePiano } from './PianoTranscriber';
import type { NeuralNote, NoteTranscriber } from '../NeuralTranscriber';

/** Piano specialist as a drop-in transcriber for the live pipeline (runs inside the transcription worker). */
export class PianoLive implements NoteTranscriber {
  backend = 'wasm';
  private ort: typeof OrtTypes | null = null;
  private session: OrtTypes.InferenceSession | null = null;
  private starting: Promise<void> | null = null;
  constructor(private modelUrl: string, private ortBase: string) {}

  private start() {
    return (this.starting ??= (async () => {
      const ort: typeof OrtTypes = await import('onnxruntime-web/wasm');
      ort.env.wasm.wasmPaths = this.ortBase;
      ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1)) : 1;
      const res = await fetch(this.modelUrl);
      if (!res.ok) throw new Error('piano model missing');
      this.session = await ort.InferenceSession.create(new Uint8Array(await res.arrayBuffer()), { executionProviders: ['wasm'], graphOptimizationLevel: 'disabled' });
      this.ort = ort;
    })());
  }
  init() { return this.start(); }

  async transcribe(audio: Float32Array, sr: number): Promise<NeuralNote[]> {
    await this.start();
    const ort = this.ort!, session = this.session!;
    const r = sr / 16000, n = Math.floor(audio.length / r), pcm = new Float32Array(n);
    for (let i = 0; i < n; i++) { const a = i * r, b = a + r; let s = 0, w = 0; for (let k = Math.floor(a); k < Math.ceil(b) && k < audio.length; k++) { const wt = Math.min(k + 1, b) - Math.max(k, a); s += audio[k] * wt; w += wt; } pcm[i] = w ? s / w : 0; }
    return transcribePiano(pcm, async (seg) => {
      const o = await session.run({ audio: new ort.Tensor('float32', seg.slice(), [1, seg.length]) });
      return { onset: (o.onset.data as Float32Array).slice(), offset: (o.offset.data as Float32Array).slice(), frame: (o.frame.data as Float32Array).slice(), velocity: (o.velocity.data as Float32Array).slice() };
    });
  }
}
