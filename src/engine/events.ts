/** Events emitted by the transcription engine (worker side) and re-emitted by AudioEngine (UI side). */
export type TranscriptionEvent =
  | { type: 'noteOn'; id: number; midi: number; velocity: number; time: number }
  | { type: 'noteUpdate'; id: number; midi: number; velocity: number }
  | { type: 'noteOff'; id: number; midi: number; time: number; velocity: number; discard?: boolean }
  | { type: 'chord'; time: number; name: string | null; root: number; bass: number; quality: string; confidence: number; pcs: number[] }
  | { type: 'frame'; time: number; active: { midi: number; velocity: number }[]; levelDb: number; onset: boolean };

export interface EngineSettings {
  /** 0..1 – higher accepts weaker notes. */
  sensitivity: number;
  /** analysis window in samples at 44.1/48kHz (4096 fast, 8192 balanced, 16384 precise) */
  windowSize: number;
  /** noise gate in dBFS */
  gateDb: number;
  a4: number;
  /** velocity trim in dB */
  gainDb: number;
}

export const DEFAULT_SETTINGS: EngineSettings = {
  sensitivity: 0.5,
  windowSize: 8192,
  gateDb: -58,
  a4: 440,
  gainDb: 0,
};

type Listener<T> = (payload: T) => void;

/** Tiny typed event emitter. */
export class Emitter<M extends Record<string, unknown>> {
  private map = new Map<keyof M, Set<Listener<never>>>();
  on<K extends keyof M>(type: K, fn: Listener<M[K]>): () => void {
    let set = this.map.get(type);
    if (!set) this.map.set(type, (set = new Set()));
    set.add(fn as Listener<never>);
    return () => set!.delete(fn as Listener<never>);
  }
  emit<K extends keyof M>(type: K, payload: M[K]) {
    this.map.get(type)?.forEach((fn) => (fn as Listener<M[K]>)(payload));
  }
}
