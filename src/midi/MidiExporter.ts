import type { Note } from '../lib/types';

export const PPQ = 480;

function vlq(n: number): number[] {
  let v = Math.max(0, Math.round(n));
  const out = [v & 0x7f];
  while ((v >>= 7) > 0) out.unshift((v & 0x7f) | 0x80);
  return out;
}
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n: number) => [(n >>> 8) & 255, n & 255];
const str = (s: string) => Array.from(s).map((c) => c.charCodeAt(0) & 255);

export interface ExportOptions { bpm: number; timeSig: { beats: number; unit: number }; name?: string; }

/** Serialise notes (beat units) to a Standard MIDI File (format 1: tempo track + note track). */
export function exportMidi(notes: Note[], opts: ExportOptions): Uint8Array {
  const usPerQuarter = Math.round(60_000_000 / opts.bpm);
  const meta: number[] = [];
  const nameBytes = str(opts.name ?? 'ChordLab');
  meta.push(0, 0xff, 0x03, ...vlq(nameBytes.length), ...nameBytes);
  meta.push(0, 0xff, 0x51, 0x03, (usPerQuarter >> 16) & 255, (usPerQuarter >> 8) & 255, usPerQuarter & 255);
  meta.push(0, 0xff, 0x58, 0x04, opts.timeSig.beats, Math.round(Math.log2(opts.timeSig.unit)), 24, 8);
  meta.push(0, 0xff, 0x2f, 0x00);

  interface Ev { tick: number; order: number; bytes: number[]; }
  const evs: Ev[] = [];
  for (const n of notes) {
    const on = Math.round(n.start * PPQ);
    const off = Math.max(on + 1, Math.round((n.start + n.duration) * PPQ));
    const vel = Math.max(1, Math.min(127, Math.round(n.velocity)));
    evs.push({ tick: on, order: 1, bytes: [0x90, n.midi & 127, vel] });
    evs.push({ tick: off, order: 0, bytes: [0x80, n.midi & 127, 0] });
  }
  evs.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const track: number[] = [0, 0xff, 0x03, ...vlq(5), ...str('Piano'), 0, 0xc0, 0]; // program 0 = Acoustic Grand
  let last = 0;
  for (const e of evs) { track.push(...vlq(e.tick - last), ...e.bytes); last = e.tick; }
  track.push(0, 0xff, 0x2f, 0x00);

  const out = [
    ...str('MThd'), ...u32(6), ...u16(1), ...u16(2), ...u16(PPQ),
    ...str('MTrk'), ...u32(meta.length), ...meta,
    ...str('MTrk'), ...u32(track.length), ...track,
  ];
  return new Uint8Array(out);
}
