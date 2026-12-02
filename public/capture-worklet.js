/* Capture processor: mixes input to mono, batches 1024-sample hops, and ships them straight to the
 * transcription worker through a dedicated MessagePort (no main-thread hop). Also reports input level. */
class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.hop = 1024;
    this.buf = new Float32Array(this.hop);
    this.pos = 0;
    this.startFrame = 0;
    this.mode = 'mix';
    this.out = null;
    this.peak = 0;
    this.sumSq = 0;
    this.n = 0;
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'port') this.out = m.port;
      if (m.type === 'mode') this.mode = m.mode;
    };
  }
  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const L = input[0];
    const R = input[1] || input[0];
    const mode = this.mode;
    for (let i = 0; i < L.length; i++) {
      const s = mode === 'left' ? L[i] : mode === 'right' ? R[i] : (L[i] + R[i]) * 0.5;
      if (this.pos === 0) this.startFrame = currentFrame + i;
      this.buf[this.pos++] = s;
      const a = s < 0 ? -s : s;
      if (a > this.peak) this.peak = a;
      this.sumSq += s * s;
      this.n++;
      if (this.pos === this.hop) {
        if (this.out) this.out.postMessage({ s: this.startFrame, d: this.buf }, [this.buf.buffer]);
        this.buf = new Float32Array(this.hop);
        this.pos = 0;
      }
    }
    if (this.n >= 2048) {
      this.port.postMessage({ type: 'level', peak: this.peak, rms: Math.sqrt(this.sumSq / this.n), channels: input.length });
      this.peak = 0; this.sumSq = 0; this.n = 0;
    }
    return true;
  }
}
registerProcessor('capture-processor', CaptureProcessor);
