/**
 * Piano-specialised transcription: port of the inference pipeline of
 * "High-resolution Piano Transcription with Pedals by Regressing Onsets and Offsets Times" (Kong et al., 2020).
 * Model weights: CC-BY-4.0, https://doi.org/10.5281/zenodo.4034264 (exported to ONNX without modification).
 * The network maps 16 kHz audio (10 s segments) to onset / offset / frame / velocity curves for the 88 piano keys at 100 fps.
 */
export const PIANO = { sr: 16000, segment: 160000, fps: 100, begin: 21, classes: 88, frames: 1001 } as const;

export interface PianoNote { midi: number; start: number; end: number; velocity: number; }
export interface SegmentOut { onset: Float32Array; offset: Float32Array; frame: Float32Array; velocity: Float32Array; }
/** Runs the ONNX model on one 10 s segment (length 160000); each output is [1001 * 88]. */
export type PianoRunner = (segment: Float32Array) => Promise<SegmentOut>;

export interface PianoOptions { onset?: number; offset?: number; frame?: number; }

/** Stitch overlapping segment outputs (50 % hop) back into one sequence, as the reference implementation does. */
function deframe(outs: Float32Array[], frames: number): Float32Array {
  const C = PIANO.classes;
  if (outs.length === 1) return outs[0];
  const keep = frames - 1; // drop the extra centre-padding frame of every segment
  const parts: Float32Array[] = [];
  const slice = (a: Float32Array, from: number, to: number) => a.subarray(from * C, to * C);
  parts.push(slice(outs[0], 0, Math.floor(keep * 0.75)));
  for (let i = 1; i < outs.length - 1; i++) parts.push(slice(outs[i], Math.floor(keep * 0.25), Math.floor(keep * 0.75)));
  parts.push(slice(outs[outs.length - 1], Math.floor(keep * 0.25), keep));
  const total = parts.reduce((s, p) => s + p.length, 0);
  const y = new Float32Array(total);
  let o = 0;
  for (const p of parts) { y.set(p, o); o += p.length; }
  return y;
}

function monotonic(x: (i: number) => number, n: number, nb: number) {
  for (let i = 0; i < nb; i++) { if (x(n - i) < x(n - i - 1)) return false; if (x(n + i) < x(n + i + 1)) return false; }
  return true;
}

/** Peak-pick a regression curve per key: returns binary events and the sub-frame time shift. */
function binarise(reg: Float32Array, frames: number, threshold: number, neighbour: number) {
  const C = PIANO.classes;
  const bin = new Uint8Array(frames * C), shift = new Float32Array(frames * C);
  for (let k = 0; k < C; k++) {
    const x = (n: number) => reg[n * C + k];
    for (let n = neighbour; n < frames - neighbour; n++) {
      if (x(n) > threshold && monotonic(x, n, neighbour)) {
        bin[n * C + k] = 1;
        shift[n * C + k] = x(n - 1) > x(n + 1) ? (x(n + 1) - x(n - 1)) / (x(n) - x(n + 1)) / 2 : (x(n + 1) - x(n - 1)) / (x(n) - x(n - 1)) / 2;
      }
    }
  }
  return { bin, shift };
}

export function extractNotes(onsetReg: Float32Array, offsetReg: Float32Array, frameOut: Float32Array, velocity: Float32Array, frames: number, opts: PianoOptions = {}): PianoNote[] {
  const C = PIANO.classes;
  const frameThr = opts.frame ?? 0.1;
  const on = binarise(onsetReg, frames, opts.onset ?? 0.3, 2);
  const off = binarise(offsetReg, frames, opts.offset ?? 0.3, 4);
  const notes: PianoNote[] = [];
  for (let k = 0; k < C; k++) {
    let bgn = -1, disappear = -1, offsetOccur = -1;
    const emit = (b: number, fin: number, offShift: number) => {
      const start = (b + on.shift[b * C + k]) / PIANO.fps, end = (fin + offShift) / PIANO.fps;
      notes.push({ midi: k + PIANO.begin, start, end: Math.max(end, start + 0.03), velocity: Math.max(1, Math.min(127, Math.round(velocity[b * C + k] * 128))) });
    };
    for (let i = 0; i < frames; i++) {
      if (on.bin[i * C + k] === 1) {
        if (bgn >= 0) { emit(bgn, Math.max(i - 1, 0), 0); disappear = -1; offsetOccur = -1; }
        bgn = i;
      }
      if (bgn >= 0 && i > bgn) {
        if (frameOut[i * C + k] <= frameThr && disappear < 0) disappear = i;
        if (off.bin[i * C + k] === 1 && offsetOccur < 0) offsetOccur = i;
        if (disappear >= 0) {
          const fin = offsetOccur >= 0 && offsetOccur - bgn > disappear - offsetOccur ? offsetOccur : disappear;
          emit(bgn, fin, off.shift[fin * C + k]);
          bgn = -1; disappear = -1; offsetOccur = -1;
        }
        if (bgn >= 0 && (i - bgn >= 600 || i === frames - 1)) { emit(bgn, i, off.shift[i * C + k]); bgn = -1; disappear = -1; offsetOccur = -1; }
      }
    }
  }
  return notes.sort((a, b) => a.start - b.start || a.midi - b.midi);
}

/** @param audio16k mono PCM at 16 kHz */
export async function transcribePiano(audio16k: Float32Array, run: PianoRunner, onProgress?: (p: number) => void, opts: PianoOptions = {}): Promise<PianoNote[]> {
  const S = PIANO.segment;
  const len = audio16k.length;
  if (len < PIANO.sr * 0.5) return [];
  const padded = Math.ceil(len / S) * S;
  const buf = new Float32Array(padded);
  buf.set(audio16k);
  const segs: number[] = [];
  for (let p = 0; p + S <= padded; p += S / 2) segs.push(p);
  const outs = { onset: [] as Float32Array[], offset: [] as Float32Array[], frame: [] as Float32Array[], velocity: [] as Float32Array[] };
  for (let i = 0; i < segs.length; i++) {
    const o = await run(buf.subarray(segs[i], segs[i] + S));
    outs.onset.push(o.onset); outs.offset.push(o.offset); outs.frame.push(o.frame); outs.velocity.push(o.velocity);
    onProgress?.((i + 1) / segs.length);
  }
  const f = (a: Float32Array[]) => deframe(a, PIANO.frames);
  const frames = Math.min(f(outs.onset).length / PIANO.classes, Math.ceil((len / PIANO.sr) * PIANO.fps));
  const cut = (a: Float32Array) => a.subarray(0, frames * PIANO.classes);
  const notes = extractNotes(cut(f(outs.onset)), cut(f(outs.offset)), cut(f(outs.frame)), cut(f(outs.velocity)), frames, opts);
  return notes.filter((n) => n.start < len / PIANO.sr);
}
