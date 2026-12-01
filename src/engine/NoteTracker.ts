import type { Detection } from './PitchDetector';
import type { TranscriptionEvent } from './events';

export interface TrackerOptions {
  /** analysis window length in seconds (used for latency compensation) */
  windowSec: number;
  hopSec: number;
  /** consecutive frames a pitch must be present before a note is created */
  onsetFrames?: number;
  /** consecutive missed frames before a note is released */
  releaseFrames?: number;
  minNoteSec?: number;
  gainDb?: number;
}

interface Candidate { firstT: number; count: number; peakAmp: number; }
interface Active {
  id: number; midi: number; start: number; lastSeen: number; missed: number;
  peakAmp: number; velocity: number; frames: number;
  hist: { t: number; amp: number }[];
  eHist: { t: number; e: number }[];
  handledOnset: number;
}

/** Converts a stream of per-frame detections into stable note-on / note-off events. */
export class NoteTracker {
  private cand = new Map<number, Candidate>();
  private act = new Map<number, Active>();
  private onsets: number[] = [];
  private nextId = 1;
  private o: Required<TrackerOptions>;
  private lastSound = 0;
  private created: { midi: number; t: number }[] = [];

  constructor(opts: TrackerOptions, private emit: (e: TranscriptionEvent) => void) {
    this.o = { onsetFrames: 2, releaseFrames: 3, minNoteSec: 0.07, gainDb: 0, ...opts };
  }

  reset() { this.cand.clear(); this.act.clear(); this.onsets = []; this.lastSound = 0; this.created = []; }

  get active() { return this.act; }

  private velocityOf(amp: number) {
    const db = 20 * Math.log10(Math.max(amp, 1e-6)) + this.o.gainDb;
    const x = Math.min(1, Math.max(0.03, (db + 52) / 44));
    return Math.max(1, Math.min(127, Math.round(127 * Math.pow(x, 0.9))));
  }

  /**
   * @param t        time of the newest sample in the analysis frame (seconds)
   * @param dets     polyphonic detections for the frame
   * @param onsetAt  time of an energy onset detected in this hop (or null)
   * @param silent   true when the short-term signal has dropped below the gate / collapsed
   * @param soundEnd time of the last hop that still carried sound
   */
  update(t: number, dets: Detection[], onsetAt: number | null, silent: boolean, soundEnd: number, probe?: (midi: number) => number) {
    const { windowSec, onsetFrames, releaseFrames } = this.o;
    if (onsetAt !== null) this.onsets.push(onsetAt);
    while (this.onsets.length && this.onsets[0] < t - windowSec * 1.2) this.onsets.shift();
    if (!silent) this.lastSound = soundEnd;

    if (silent) {
      // Everything stopped: close notes right where the sound actually ended (no window-induced lag).
      for (const a of [...this.act.values()]) this.release(a, Math.max(a.start, Math.min(soundEnd, t)));
      this.cand.clear();
      return;
    }

    const seen = new Set<number>();
    for (const d of dets) {
      seen.add(d.midi);
      const a = this.act.get(d.midi);
      if (a) {
        a.missed = 0;
        a.lastSeen = t;
        a.frames++;
        a.hist.push({ t, amp: d.amp });
        if (a.hist.length > 12) a.hist.shift();
        // velocity: peak amplitude during first ~150 ms
        if (t - a.start < 0.18 && d.amp > a.peakAmp) {
          a.peakAmp = d.amp;
          const v = this.velocityOf(d.amp);
          if (Math.abs(v - a.velocity) >= 2) { a.velocity = v; this.emit({ type: 'noteUpdate', id: a.id, midi: a.midi, velocity: v }); }
        }
        continue;
      }
      // flicker guard: weak semitone neighbour of a sounding note is almost always leakage / vibrato
      const nb = this.act.get(d.midi - 1) ?? this.act.get(d.midi + 1);
      if (nb && d.amp < nb.peakAmp * 0.5) continue;

      // transient guard: pitches that are exact partials (12/19/24/28/31 semitones) of a sounding note need longer evidence
      const need = [12, 19, 24, 28, 31, 34].some((iv) => this.act.has(d.midi - iv) || this.cand.has(d.midi - iv)) ? onsetFrames + 2 : onsetFrames;
      const c = this.cand.get(d.midi);
      if (c) { c.count++; c.peakAmp = Math.max(c.peakAmp, d.amp); }
      else this.cand.set(d.midi, { firstT: t, count: 1, peakAmp: d.amp });
      const cc = this.cand.get(d.midi)!;
      if (cc.count >= need) {
        this.cand.delete(d.midi);
        this.create(d, cc, t);
      }
    }
    for (const m of [...this.cand.keys()]) if (!seen.has(m)) this.cand.delete(m);
    if (probe) {
      for (const a of [...this.act.values()]) {
        a.eHist.push({ t, e: probe(a.midi) });
        if (a.eHist.length > 16) a.eHist.shift();
        if (seen.has(a.midi)) this.maybeRetrigger(a, dets.find((d) => d.midi === a.midi)!, t);
      }
    }
    for (const a of [...this.act.values()]) {
      if (seen.has(a.midi)) continue;
      a.missed++;
      if (a.missed >= releaseFrames) {
        // The window still "remembers" the note for a while after it ended; compensate.
        const end = a.lastSeen - this.o.windowSec * 0.38;
        this.release(a, Math.max(a.start + 0.03, Math.min(end, this.lastSound)));
      }
    }
  }

  private create(d: Detection, c: Candidate, t: number) {
    const { windowSec } = this.o;
    // Prefer a real energy onset that happened shortly before the pitch became visible.
    let start = t - windowSec * 0.34;
    const lo = c.firstT - windowSec * 0.62, hi = c.firstT;
    const on = this.onsets.find((x) => x >= lo && x <= hi);
    if (on !== undefined) start = on;
    start = Math.max(0, start);
    const velocity = this.velocityOf(c.peakAmp);
    const a: Active = {
      id: this.nextId++, midi: d.midi, start, lastSeen: t, missed: 0, peakAmp: c.peakAmp,
      velocity, frames: c.count, hist: [{ t, amp: d.amp }], eHist: [], handledOnset: on ?? -1,
    };
    this.act.set(d.midi, a);
    this.created.push({ midi: d.midi, t: start });
    if (this.created.length > 16) this.created.shift();
    this.emit({ type: 'noteOn', id: a.id, midi: a.midi, velocity, time: start });
  }

  private maybeRetrigger(a: Active, d: Detection, t: number) {
    if (a.eHist.length < 4) return;
    const on = this.onsets.find((x) => x > a.start + 0.1 && x > a.handledOnset + 0.06 && x >= t - 0.12 && x <= t);
    if (on === undefined) return;
    // an octave / twelfth struck *above* this note adds energy to its upper partials without re-striking it
    if (this.created.some((c) => Math.abs(c.t - on) < 0.15 && [12, 19, 24, 28].includes(c.midi - a.midi))) return;
    // short-window energy of this note's partials just before the onset vs. now
    let before = 0;
    for (const h of a.eHist) if (h.t <= on + 0.001) before = h.e;
    let now = 0;
    for (const h of a.eHist) if (h.t > on) now = Math.max(now, h.e);
    if (before <= 0 || now < before * 2.4) return;
    a.handledOnset = on;
    this.release(a, on);
    this.create(d, { firstT: t, count: 2, peakAmp: d.amp }, t);
    const n = this.act.get(d.midi);
    if (n) { n.start = on; n.handledOnset = on; }
  }

  private release(a: Active, end: number) {
    this.act.delete(a.midi);
    const time = Math.max(end, a.start + 0.02);
    // blips shorter than minNoteSec are transients / leakage, not notes
    this.emit({ type: 'noteOff', id: a.id, midi: a.midi, time, velocity: a.velocity, discard: time - a.start < this.o.minNoteSec });
  }

  /** End every active note at time t (recording stopped). */
  flush(t: number) {
    for (const a of [...this.act.values()]) this.release(a, Math.max(a.start + 0.02, Math.min(t, a.lastSeen)));
    this.cand.clear();
  }
}
