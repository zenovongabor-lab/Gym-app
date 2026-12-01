import type { Note } from '../lib/types';
import { createMaster, scheduleNote } from './PianoSynth';

/** Look-ahead scheduler: plays project notes through the shared AudioContext. */
export class Player {
  private ctx: AudioContext;
  private master: GainNode | null = null;
  private voices: GainNode | null = null;
  private timer: number | null = null;
  private t0 = 0; // ctx time corresponding to pos0
  private pos0 = 0; // beat
  private scheduledUpTo = 0; // beat
  private bpm = 120;
  private getNotes: () => Note[];
  playing = false;

  constructor(ctx: AudioContext, getNotes: () => Note[]) { this.ctx = ctx; this.getNotes = getNotes; }

  position(): number { return this.playing ? this.pos0 + ((this.ctx.currentTime - this.t0) * this.bpm) / 60 : this.pos0; }

  start(fromBeat: number, bpm: number) {
    this.stopVoices();
    this.master ??= createMaster(this.ctx);
    this.voices = this.ctx.createGain();
    this.voices.connect(this.master);
    this.bpm = bpm; this.pos0 = fromBeat; this.scheduledUpTo = fromBeat;
    this.t0 = this.ctx.currentTime + 0.06;
    this.playing = true;
    this.pump();
    this.timer = window.setInterval(() => this.pump(), 25);
  }

  /** Re-sync after a tempo change while playing. */
  setBpm(bpm: number) { if (this.playing) this.start(this.position(), bpm); else this.bpm = bpm; }

  pause(): number {
    const p = this.position();
    this.playing = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.stopVoices();
    this.pos0 = p;
    return p;
  }

  stop(toBeat = 0) { this.pause(); this.pos0 = toBeat; }

  private stopVoices() {
    if (this.voices) {
      const v = this.voices;
      v.gain.cancelScheduledValues(this.ctx.currentTime);
      v.gain.setTargetAtTime(0, this.ctx.currentTime, 0.015);
      setTimeout(() => v.disconnect(), 400);
      this.voices = null;
    }
  }

  private pump() {
    if (!this.playing || !this.voices) return;
    const spb = 60 / this.bpm;
    const horizon = this.pos0 + (this.ctx.currentTime + 0.18 - this.t0) / spb;
    for (const n of this.getNotes()) {
      if (n.start >= this.scheduledUpTo && n.start < horizon) {
        scheduleNote(this.ctx, this.voices, n.midi, n.velocity, this.t0 + (n.start - this.pos0) * spb, n.duration * spb);
      }
    }
    this.scheduledUpTo = Math.max(this.scheduledUpTo, horizon);
  }

  /** Play a short audition tone (keyboard click, note creation). */
  audition(midi: number, velocity = 90, seconds = 0.5) {
    this.master ??= createMaster(this.ctx);
    scheduleNote(this.ctx, this.master, midi, velocity, this.ctx.currentTime + 0.005, seconds);
  }
}

/** Click track used while recording so the performance lands on the grid. */
export class Metronome {
  private timer: number | null = null;
  private next = 0;
  private beat = 0;
  constructor(private ctx: AudioContext) {}

  start(t0: number, bpm: number, beatsPerBar: number) {
    this.stop();
    const spb = 60 / bpm;
    this.next = t0; this.beat = 0;
    const pump = () => {
      while (this.next < this.ctx.currentTime + 0.15) {
        const accent = this.beat % beatsPerBar === 0;
        const o = this.ctx.createOscillator(), g = this.ctx.createGain();
        o.frequency.value = accent ? 1760 : 1100;
        g.gain.setValueAtTime(0.0001, this.next);
        g.gain.exponentialRampToValueAtTime(0.25, this.next + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, this.next + 0.05);
        o.connect(g).connect(this.ctx.destination);
        o.start(this.next); o.stop(this.next + 0.06);
        this.next += spb; this.beat++;
      }
    };
    pump();
    this.timer = window.setInterval(pump, 30);
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }
}
