import { audioEngine } from '../engine/AudioEngine';
import type { TranscriptionEvent } from '../engine/events';
import { useProject, notesAt } from '../store/project';
import { useTransport } from '../store/transport';
import { useLive, type LiveNote } from '../store/live';
import { useAudio } from '../store/audio';
import { useView } from '../store/view';
import { useSong } from '../store/song';
import { Metronome, Player } from '../playback/Player';
import { encodeWav, renderPcm } from '../playback/PianoSynth';
import { exportMidi } from '../midi/MidiExporter';
import { importMidi } from '../midi/MidiImporter';
import type { Note } from '../lib/types';

/**
 * Studio controller: the only module that knows about both the audio pipeline and the UI stores.
 * Components call these functions; the audio engine talks back through typed events.
 */

let player: Player | null = null;
let metronome: Metronome | null = null;
let raf = 0;
let rec: { t0: number; startBeat: number; bpm: number; live: Record<number, LiveNote>; hadNotes: number } | null = null;
let initialised = false;

const proj = () => useProject.getState();
const tr = () => useTransport.getState();

function getPlayer() {
  const ctx = audioEngine.ensureContext();
  player ??= new Player(ctx, () => useProject.getState().notes);
  metronome ??= new Metronome(ctx);
  return player;
}

export const contentEnd = () => proj().notes.reduce((m, n) => Math.max(m, n.start + n.duration), 0);
export const flashMessage = (m: string) => flash(m);
const flash = (message: string | null, ms = 4000) => {
  tr().set({ message });
  if (message) setTimeout(() => tr().message === message && tr().set({ message: null }), ms);
};

// ------------------------------------------------------------------ engine events
function sameActive(a: Record<number, number>, b: Record<number, number>) {
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Math.abs((a as Record<string, number>)[k] - ((b as Record<string, number>)[k] ?? -99)) < 4);
}

function onChord(ev: Extract<TranscriptionEvent, { type: 'chord' }>) {
  const song = useSong.getState();
  const act: Record<number, number> = {};
  for (const pc of ev.pcs) act[60 + ((pc + 12 - 0) % 12)] = 90; // show chord tones around middle C
  useLive.getState().setActive(act);
  const recording = tr().status === 'recording' && rec && useAudio.getState().mode === 'song';
  let segs = song.segments;
  if (recording) {
    const last = segs[segs.length - 1];
    if (ev.name && last && last.name === ev.name && ev.time - last.end < 0.6) segs = [...segs.slice(0, -1), { ...last, end: ev.time }];
    else if (ev.name) segs = [...segs, { start: Math.max(0, ev.time - 0.2), end: ev.time, name: ev.name }];
  }
  useSong.getState().set({ current: ev.name, segments: segs, time: ev.time });
}

function onTranscription(ev: TranscriptionEvent) {
  if (ev.type === 'chord') { onChord(ev); return; }
  if (ev.type === 'frame') {
    if (tr().status === 'playing') return; // don't "hear" our own playback
    const next: Record<number, number> = {};
    for (const a of ev.active) next[a.midi] = a.velocity;
    if (!sameActive(useLive.getState().active, next)) useLive.getState().setActive(next);
    return;
  }
  if (!rec) return;
  const beatsPerSec = rec.bpm / 60;
  if (ev.type === 'noteOn') {
    rec.live[ev.id] = { id: ev.id, midi: ev.midi, start: rec.startBeat + Math.max(0, ev.time) * beatsPerSec, velocity: ev.velocity };
    useLive.getState().setLive({ ...rec.live });
  } else if (ev.type === 'noteUpdate') {
    const l = rec.live[ev.id];
    if (l) { l.velocity = ev.velocity; useLive.getState().setLive({ ...rec.live }); }
  } else if (ev.type === 'noteOff') {
    const l = rec.live[ev.id];
    delete rec.live[ev.id];
    useLive.getState().setLive({ ...rec.live });
    if (!l || ev.discard) return;
    const end = rec.startBeat + ev.time * beatsPerSec;
    const duration = Math.max(0.03, end - l.start);
    proj().addNotes([{ midi: l.midi, start: l.start, duration, velocity: l.velocity, rawStart: l.start, rawDuration: duration }]);
  }
}

export function initStudio() {
  if (initialised) return;
  initialised = true;
  audioEngine.events.on('transcription', onTranscription);
  audioEngine.events.on('level', (l) => useLive.getState().setLevel(l.rmsDb));
  audioEngine.events.on('level', (l) => useAudio.getState().set({ channels: l.channels }));
  audioEngine.events.on('devices', (devices) => {
    const a = useAudio.getState();
    a.set({ devices, deviceId: devices.some((d) => d.id === a.deviceId) ? a.deviceId : devices[0]?.id ?? '' });
  });
  audioEngine.events.on('status', (s) => {
    useAudio.getState().set({ status: s.state, error: s.message ?? null, sampleRate: audioEngine.sampleRate });
    if (s.state === 'listening') {
      const ctx = audioEngine.ctx!;
      useAudio.getState().set({ latencyMs: Math.round(((ctx.baseLatency ?? 0) + 1024 / ctx.sampleRate) * 1000) });
    }
    if (s.state !== 'listening') { useLive.getState().setActive({}); useLive.getState().setLevel(-120); }
  });
  try {
    const saved = localStorage.getItem('chordlab.project');
    if (saved) loadProjectJson(saved, true);
  } catch { /* ignore */ }
  let t: number | undefined;
  useProject.subscribe((s, p) => {
    if (s.notes === p.notes && s.bpm === p.bpm && s.timeSig === p.timeSig) return;
    clearTimeout(t);
    t = window.setTimeout(() => { try { localStorage.setItem('chordlab.project', projectJson()); } catch { /* quota */ } }, 600);
  });
}

// ------------------------------------------------------------------ input
export async function startListening() {
  await audioEngine.start(useAudio.getState().deviceId || undefined);
}
export async function startCapture() {
  useAudio.getState().set({ source: 'display' });
  await audioEngine.startDisplay();
}
export function setMode(mode: 'notes' | 'song' | 'ai' | 'analyse') {
  useAudio.getState().set({ mode });
  audioEngine.setMode(mode === 'analyse' ? 'song' : mode); // Song analysis: cheap live chord display while the audio is being recorded
  useLive.getState().setActive({});
  useSong.getState().set({ current: null });
}
export async function stopListening() {
  if (tr().status === 'recording') await stop();
  await audioEngine.stop();
}
export async function selectDevice(id: string) {
  useAudio.getState().set({ deviceId: id });
  if (audioEngine.listening) await audioEngine.start(id);
}
export async function refreshDevices() { await audioEngine.listDevices(); }

// ------------------------------------------------------------------ transport
function clockLoop() {
  cancelAnimationFrame(raf);
  const tick = () => {
    const st = tr().status;
    if (st === 'recording' && rec) {
      const ctx = audioEngine.ctx!;
      const pos = rec.startBeat + ((ctx.currentTime - rec.t0) * rec.bpm) / 60;
      tr().set({ position: pos });
    } else if (st === 'playing' && player) {
      const pos = player.position();
      const end = contentEnd();
      tr().set({ position: pos });
      const act: Record<number, number> = {};
      for (const n of notesAt(proj().notes, pos)) act[n.midi] = n.velocity;
      if (!sameActive(useLive.getState().active, act)) useLive.getState().setActive(act);
      if (pos > end + 0.25) { pause(true); return; }
    } else return;
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

export async function record() {
  const st = tr().status;
  if (st === 'recording') return;
  if (st === 'playing') pause();
  if (!audioEngine.listening) await startListening();
  if (!audioEngine.listening) return;
  const p = getPlayer();
  if (useAudio.getState().mode === 'song') useSong.getState().set({ segments: [], current: null });
  void p;
  if (useAudio.getState().mode !== 'song') proj().checkpoint(); // one undo step for the whole take
  const bpm = proj().bpm;
  const startBeat = tr().position;
  const t0 = audioEngine.beginTake();
  rec = { t0, startBeat, bpm, live: {}, hadNotes: proj().notes.length };
  useLive.getState().setLive({});
  if (tr().metronome) metronome?.start(t0, bpm, proj().timeSig.beats);
  tr().set({ status: 'recording', takeStart: startBeat, takeAudio: null });
  clockLoop();
}

export async function stop() {
  const st = tr().status;
  if (st === 'recording' && rec) {
    metronome?.stop();
    const flushed = new Promise<void>((res) => { const off = audioEngine.events.on('flushed', () => { off(); res(); }); setTimeout(res, useAudio.getState().mode === 'ai' ? 120000 : 600); });
    const audio = audioEngine.endTake();
    await flushed;
    const blob = await audio;
    const pos = tr().position;
    const mode = useAudio.getState().mode;
    const song = mode === 'song';
    const startBeat = rec.startBeat;
    const added = song ? useSong.getState().segments.length : proj().notes.length - rec.hadNotes;
    rec = null;
    useLive.getState().setLive({});
    if (mode === 'analyse') {
      tr().set({ status: 'idle', position: pos, takeAudio: blob });
      if (!blob) { if (!song) useProject.setState((s) => ({ past: s.past.slice(0, -1) })); flash('No audio was recorded.'); return; }
      try { const { mono, sr } = await audioEngine.decodeToMono(await blob.arrayBuffer()); await analyseSong(mono, sr, 'your recording', useAudio.getState().removeVoice, startBeat); }
      catch (e) { flash(`Could not analyse the recording: ${e instanceof Error ? e.message : String(e)}`, 8000); }
      return;
    }
    if (added <= 0) { // nothing recorded – drop the pointless undo step
      if (!song) useProject.setState((s) => ({ past: s.past.slice(0, -1) }));
      flash('Nothing was detected. Check the input level / device and try again.');
    }
    tr().set({ status: 'idle', position: pos, takeAudio: blob });
    return;
  }
  if (st === 'playing' || st === 'paused') {
    player?.stop(tr().position);
    useLive.getState().setActive({});
    tr().set({ status: 'idle' });
    return;
  }
  tr().set({ position: 0 }); // stop while idle = return to start
}

export function play() {
  const st = tr().status;
  if (st === 'recording') return;
  const p = getPlayer();
  let pos = tr().position;
  if (pos >= contentEnd() - 0.01) pos = 0;
  if (!proj().notes.length) { flash('Nothing to play yet — record, import a MIDI file, or load the demo.'); return; }
  p.start(pos, proj().bpm);
  tr().set({ status: 'playing', position: pos });
  clockLoop();
}

export function pause(atEnd = false) {
  if (tr().status !== 'playing') return;
  const pos = player?.pause() ?? tr().position;
  useLive.getState().setActive({});
  tr().set({ status: atEnd ? 'idle' : 'paused', position: atEnd ? contentEnd() : pos });
}

export function togglePlay() { tr().status === 'playing' ? pause() : play(); }

export function seek(beat: number) {
  const b = Math.max(0, beat);
  tr().set({ position: b });
  if (tr().status === 'playing') player?.start(b, proj().bpm);
}
export const rewind = () => seek(0);

export function setTempo(bpm: number, retime = false) {
  if (tr().status === 'recording') return;
  if (retime) proj().retimeToBpm(bpm); else proj().setBpm(bpm);
  if (tr().status === 'playing') player?.setBpm(proj().bpm);
}

export function setMetronome(on: boolean) { tr().set({ metronome: on }); }

export function auditionNote(midi: number, velocity = 90, seconds = 0.5) {
  getPlayer().audition(midi, velocity, seconds);
}

// ------------------------------------------------------------------ analysis of audio files
let analysing = false;

/**
 * Full song pipeline: (1) remove the voice with a neural separator, (2) transcribe the music, (3) transcribe the voice,
 * (4) put every note on the timeline at its true time. Voice notes are tagged so they get their own colour.
 */
export async function analyseSong(mono: Float32Array, sr: number, label: string, removeVoice = true, baseBeat = 0) {
  if (analysing) return flash('Already analysing — please wait.');
  analysing = true;
  try {
    if (useAudio.getState().engine === 'piano') {
      try {
        flash('Preparing audio…', 120000);
        const pcm16 = await audioEngine.resampleTo(mono, sr, 16000);
        const pn = await audioEngine.transcribePiano(pcm16, (p) => flash(`Transcribing piano… ${Math.round(p * 100)}%`, 900000));
        const bpmP = proj().bpm;
        proj().checkpoint();
        proj().addNotes(pn.map((n) => {
          const start = baseBeat + (n.start * bpmP) / 60, duration = Math.max(0.03, ((n.end - n.start) * bpmP) / 60);
          return { midi: n.midi, start, duration, velocity: n.velocity, rawStart: start, rawDuration: duration, track: 'music' as const };
        }));
        flash(`Done: ${pn.length} piano notes from ${label}.`, 9000);
        return;
      } catch (e) {
        flash(`Piano model unavailable (${e instanceof Error ? e.message : e}). Using the general engine instead.`, 9000);
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
    let music = mono, voice: Float32Array | null = null, rate = sr;
    if (removeVoice) {
      try {
        flash('Preparing audio…', 120000);
        const pcm = await audioEngine.resampleTo44k(mono, sr);
        const sep = await audioEngine.separate(pcm, (p, stage) => flash(`${stage}… ${Math.round(p * 100)}%`, 600000));
        music = sep.instrumental; rate = 44100;
        // only treat the vocal stem as a real voice when it carries a meaningful share of the energy
        const rms = (a: Float32Array) => { let e = 0; for (let i = 0; i < a.length; i += 4) e += a[i] * a[i]; return Math.sqrt(e / (a.length / 4)); };
        const share = rms(sep.vocals) / (rms(pcm) + 1e-9);
        console.log('[song] vocal share', share.toFixed(3), 'provider', sep.provider);
        if (share > 0.2) voice = sep.vocals; else flash('No singing voice detected — transcribing the music only.', 5000);
      } catch (e) {
        flash(`Voice removal failed (${e instanceof Error ? e.message : e}). Transcribing the full mix instead.`, 9000);
        await new Promise((r) => setTimeout(r, 1200));
      }
    }
    flash('Transcribing the music…', 600000);
    const mNotes = await audioEngine.analysePcm(music, rate, (p) => flash(`Transcribing the music… ${Math.round(p * 100)}%`, 600000));
    let vNotes: typeof mNotes = [];
    if (voice) {
      flash('Transcribing the voice…', 600000);
      vNotes = await audioEngine.analysePcm(voice, rate, (p) => flash(`Transcribing the voice… ${Math.round(p * 100)}%`, 600000));
    }
    const bpm = proj().bpm;
    const toNote = (n: { midi: number; start: number; end: number; velocity: number }, track: 'music' | 'voice') => {
      const start = baseBeat + (n.start * bpm) / 60;
      const duration = Math.max(0.03, ((n.end - n.start) * bpm) / 60);
      return { midi: n.midi, start, duration, velocity: n.velocity, rawStart: start, rawDuration: duration, track };
    };
    if (proj().past.length === 0 || tr().status !== 'idle') proj().checkpoint(); else proj().checkpoint();
    proj().addNotes([...mNotes.map((n) => toNote(n, 'music')), ...vNotes.map((n) => toNote(n, 'voice'))]);
    flash(`Done: ${mNotes.length} music notes${voice ? ` + ${vNotes.length} voice notes (blue)` : ''} from ${label}.`, 9000);
  } finally {
    analysing = false;
  }
}

export async function transcribeFile(file: File) {
  try {
    flash(`Reading ${file.name}…`, 120000);
    const { mono, sr } = await audioEngine.decodeToMono(await file.arrayBuffer());
    await analyseSong(mono, sr, file.name, useAudio.getState().removeVoice, proj().notes.length ? tr().position : 0);
  } catch (e) {
    flash(`Could not analyse file: ${e instanceof Error ? e.message : String(e)}`, 8000);
  }
}

// ------------------------------------------------------------------ files
function download(data: Blob | Uint8Array, name: string, type = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function exportMidiFile() {
  const { notes, bpm, timeSig } = proj();
  if (!notes.length) return flash('Nothing to export yet.');
  download(exportMidi(notes, { bpm, timeSig, name: 'ChordLab' }), 'chordlab.mid', 'audio/midi');
}

export async function exportAudioFile(kind: 'take' | 'piano') {
  if (kind === 'take') {
    const b = tr().takeAudio;
    if (!b) return flash('No recorded audio from the last take is available.');
    return download(b, `chordlab-take.${b.type.includes('ogg') ? 'ogg' : b.type.includes('mp4') ? 'm4a' : 'webm'}`);
  }
  const { notes, bpm } = proj();
  if (!notes.length) return flash('Nothing to render yet.');
  flash('Rendering piano audio…', 30000);
  const buf = await renderPcm(notes, bpm);
  download(encodeWav(buf), 'chordlab-piano.wav', 'audio/wav');
  flash('WAV exported.');
}

export async function importMidiFile(file: File) {
  try {
    const m = importMidi(new Uint8Array(await file.arrayBuffer()));
    proj().checkpoint();
    const notes: Note[] = m.notes.map((n, i) => ({
      id: i + 1, midi: n.midi, start: n.start, duration: n.duration, velocity: n.velocity, rawStart: n.start, rawDuration: n.duration,
    }));
    const keepHistory = { past: proj().past, future: [] as never[] };
    proj().load({ notes, bpm: m.bpm, timeSig: m.timeSig });
    useProject.setState(keepHistory);
    tr().set({ position: 0 });
    flash(`Imported ${notes.length} notes @ ${m.bpm} BPM.`);
  } catch (e) {
    flash(`Could not import MIDI: ${e instanceof Error ? e.message : String(e)}`, 7000);
  }
}

export function projectJson(): string {
  const { notes, bpm, timeSig } = proj();
  return JSON.stringify({ app: 'ChordLab', version: 1, bpm, timeSig, notes });
}
export function loadProjectJson(text: string, silent = false) {
  const p = JSON.parse(text);
  if (!Array.isArray(p.notes)) throw new Error('Not a ChordLab project');
  proj().load({ notes: p.notes, bpm: p.bpm ?? 120, timeSig: p.timeSig ?? { beats: 4, unit: 4 } });
  if (!silent) flash(`Loaded project (${p.notes.length} notes).`);
}
export function saveProjectFile() { download(new Blob([projectJson()], { type: 'application/json' }), 'chordlab-project.json'); }
export async function openProjectFile(file: File) {
  try { loadProjectJson(await file.text()); } catch (e) { flash(`Could not open project: ${e instanceof Error ? e.message : String(e)}`, 7000); }
}

export function clearAll() {
  if (tr().status === 'recording') return;
  player?.stop(0);
  tr().set({ status: 'idle', position: 0 });
  proj().clear();
  useView.getState().setScroll(0, useView.getState().scrollY);
}

/** A small hand-written MIDI sequence (NOT transcription) for trying out the editor and playback. */
export function loadDemoSequence() {
  const notes: Note[] = [];
  let id = 1;
  const add = (midi: number, start: number, duration: number, velocity: number) =>
    notes.push({ id: id++, midi, start, duration, velocity, rawStart: start, rawDuration: duration });
  const bars = [
    { bass: 48, chord: [60, 64, 67] }, { bass: 43, chord: [59, 62, 67] },
    { bass: 45, chord: [60, 64, 69] }, { bass: 41, chord: [60, 65, 69] },
  ];
  bars.forEach((b, i) => {
    const s = i * 4;
    add(b.bass, s, 4, 78);
    b.chord.forEach((m, k) => add(m, s + k * 0.5 + 0.02 * k, 3.5 - k * 0.5, 70 + k * 6));
  });
  [76, 79, 77, 76, 74, 72, 74, 76, 77, 79, 81, 79, 77, 76, 74, 72].forEach((m, i) => add(m, i * 0.5, 0.45, 88 + ((i * 7) % 28)));
  useProject.getState().checkpoint();
  useProject.getState().load({ notes, bpm: 100, timeSig: { beats: 4, unit: 4 } });
}


// ------------------------------------------------------------------ chord audition / progression playback
import { CHORD_TEMPLATES } from '../music/ChordRecognizer';
import { NOTE_NAMES } from '../lib/music';

/** "F#m7" -> MIDI notes (root in the octave below middle C, upper voices stacked above). */
export function chordMidis(name: string): number[] {
  const m = /^([A-G]#?)([^/]*)/.exec(name);
  if (!m) return [];
  const root = NOTE_NAMES.indexOf(m[1] as (typeof NOTE_NAMES)[number]);
  const tpl = CHORD_TEMPLATES.find((t) => t.suffix === m[2]);
  if (root < 0 || !tpl) return [];
  const base = 48 + root;
  return [base - 12, ...tpl.intervals.map((iv) => base + iv)];
}

export function playChord(name: string, seconds = 1.2) {
  for (const n of chordMidis(name)) getPlayer().audition(n, 80, seconds);
}

let progTimers: number[] = [];
export function stopProgression() { progTimers.forEach(clearTimeout); progTimers = []; }
/** Plays a list of chords one after another. `beats` = length of each chord in quarter notes. */
export function playProgression(chords: { name: string; beats: number }[], bpm: number) {
  stopProgression();
  let t = 0;
  for (const c of chords) {
    const sec = (c.beats * 60) / bpm;
    progTimers.push(window.setTimeout(() => playChord(c.name, Math.max(0.4, sec * 0.95)), t * 1000));
    t += sec;
  }
}

/** Write the project to local storage right now (called before an update restart). */
export function persistNow() { try { localStorage.setItem('chordlab.project', projectJson()); } catch { /* quota */ } }
