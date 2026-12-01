export interface ImportedNote { midi: number; start: number; duration: number; velocity: number; }
export interface ImportedMidi { notes: ImportedNote[]; bpm: number; timeSig: { beats: number; unit: number }; }

/**
 * Parse a Standard MIDI File (format 0/1). Output times are in quarter-note beats *at the file's first tempo*:
 * tempo changes are honoured by converting through seconds, so playback timing is preserved.
 */
export function importMidi(data: Uint8Array): ImportedMidi {
  let p = 0;
  const rd32 = () => { const v = ((data[p] << 24) | (data[p + 1] << 16) | (data[p + 2] << 8) | data[p + 3]) >>> 0; p += 4; return v; };
  const rd16 = () => { const v = (data[p] << 8) | data[p + 1]; p += 2; return v; };
  const tag = () => { const s = String.fromCharCode(data[p], data[p + 1], data[p + 2], data[p + 3]); p += 4; return s; };
  if (tag() !== 'MThd') throw new Error('Not a MIDI file');
  const hlen = rd32();
  rd16(); // format
  const ntracks = rd16();
  const division = rd16();
  p = 8 + hlen;
  if (division & 0x8000) throw new Error('SMPTE time division is not supported');
  const ppq = division;

  interface Raw { tick: number; midi: number; vel: number; on: boolean; }
  const raw: Raw[] = [];
  const tempos: { tick: number; uspq: number }[] = [];
  let timeSig = { beats: 4, unit: 4 };

  for (let t = 0; t < ntracks && p < data.length; t++) {
    if (tag() !== 'MTrk') throw new Error('Corrupt MIDI track');
    const len = rd32();
    const end = p + len;
    let tick = 0, status = 0;
    const vl = () => { let v = 0, b; do { b = data[p++]; v = (v << 7) | (b & 0x7f); } while (b & 0x80); return v; };
    while (p < end) {
      tick += vl();
      let b = data[p];
      if (b & 0x80) { status = b; p++; } else b = status;
      const type = status & 0xf0;
      if (status === 0xff) {
        const mt = data[p++]; const ml = vl();
        if (mt === 0x51 && ml === 3) tempos.push({ tick, uspq: (data[p] << 16) | (data[p + 1] << 8) | data[p + 2] });
        if (mt === 0x58 && ml >= 2 && tick === 0) timeSig = { beats: data[p], unit: 2 ** data[p + 1] };
        p += ml;
      } else if (status === 0xf0 || status === 0xf7) { p += vl(); }
      else if (type === 0xc0 || type === 0xd0) p += 1;
      else {
        const a = data[p++], c = data[p++];
        if (type === 0x90) raw.push({ tick, midi: a, vel: c, on: c > 0 });
        else if (type === 0x80) raw.push({ tick, midi: a, vel: 0, on: false });
      }
    }
    p = end;
  }

  tempos.sort((a, b) => a.tick - b.tick);
  if (!tempos.length || tempos[0].tick > 0) tempos.unshift({ tick: 0, uspq: 500000 }); // MIDI default 120 bpm
  const bpm0 = 60_000_000 / tempos[0].uspq;
  // tick -> seconds via tempo map -> beats at first tempo
  const toBeats = (tick: number) => {
    let sec = 0, lastTick = 0, uspq = tempos[0].uspq;
    for (const tp of tempos) {
      if (tp.tick > tick) break;
      sec += ((tp.tick - lastTick) * uspq) / ppq / 1e6;
      lastTick = tp.tick; uspq = tp.uspq;
    }
    sec += ((tick - lastTick) * uspq) / ppq / 1e6;
    return (sec * bpm0) / 60;
  };

  raw.sort((a, b) => a.tick - b.tick || Number(a.on) - Number(b.on));
  const open = new Map<number, Raw[]>();
  const notes: ImportedNote[] = [];
  for (const e of raw) {
    if (e.on) { const q = open.get(e.midi) ?? []; q.push(e); open.set(e.midi, q); }
    else {
      const q = open.get(e.midi);
      const s = q?.shift();
      if (s) notes.push({ midi: s.midi, start: toBeats(s.tick), duration: Math.max(0.01, toBeats(e.tick) - toBeats(s.tick)), velocity: s.vel });
    }
  }
  notes.sort((a, b) => a.start - b.start || a.midi - b.midi);
  return { notes, bpm: Math.round(bpm0 * 100) / 100, timeSig };
}
