import { useEffect, useRef, useState } from 'react';
import { useTransport } from '../store/transport';
import { useProject } from '../store/project';
import { IconButton, Icon, Label } from './ui';
import { beatsToSeconds, formatClock } from '../lib/music';
import {
  clearAll, exportAudioFile, exportMidiFile, importMidiFile, loadDemoSequence, openProjectFile, pause, play, record, rewind,
  saveProjectFile, setMetronome, setTempo, stop, transcribeFile,
} from '../app/studio';

function Menu({ label, children }: { label: string; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', h);
    return () => window.removeEventListener('mousedown', h);
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <IconButton onClick={() => setOpen(!open)} active={open}>{label} <span className="ml-1 text-[9px] opacity-60">▾</span></IconButton>
      {open && <div className="absolute right-0 top-9 z-50 w-60 rounded-lg border border-line bg-panel2 shadow-2xl py-1.5 text-[12px]">{children(() => setOpen(false))}</div>}
    </div>
  );
}
const Item = ({ onClick, children, hint }: { onClick: () => void; children: React.ReactNode; hint?: string }) => (
  <button onClick={onClick} className="w-full text-left px-3 py-1.5 hover:bg-white/5 flex justify-between gap-3">
    <span>{children}</span>{hint && <span className="text-muted">{hint}</span>}
  </button>
);
const Sep = () => <div className="my-1 border-t border-line" />;

function FilePick({ accept, onFile, children, close }: { accept: string; onFile: (f: File) => void; children: React.ReactNode; close: () => void }) {
  return (
    <label className="block w-full px-3 py-1.5 hover:bg-white/5 cursor-pointer">
      {children}
      <input type="file" accept={accept} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) { onFile(f); close(); } e.target.value = ''; }} />
    </label>
  );
}

/** Record / stop / play / pause / undo / clear / export. */
export function RecordingController() {
  const status = useTransport((s) => s.status);
  const position = useTransport((s) => s.position);
  const metronome = useTransport((s) => s.metronome);
  const takeAudio = useTransport((s) => s.takeAudio);
  const bpm = useProject((s) => s.bpm);
  const ts = useProject((s) => s.timeSig);
  const canUndo = useProject((s) => s.past.length > 0);
  const canRedo = useProject((s) => s.future.length > 0);
  const hasNotes = useProject((s) => s.notes.length > 0);
  const [bpmText, setBpmText] = useState(String(bpm));
  useEffect(() => setBpmText(String(Math.round(bpm * 100) / 100)), [bpm]);

  const rec = status === 'recording';
  const sec = beatsToSeconds(position, bpm);
  const bar = Math.floor(position / ts.beats) + 1, beat = Math.floor(position % ts.beats) + 1;
  const commitBpm = () => { const v = parseFloat(bpmText); if (isFinite(v)) setTempo(v); else setBpmText(String(bpm)); };

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <IconButton onClick={rewind} title="Return to start (Home)" aria-label="Rewind">{Icon.rewind}</IconButton>
      <IconButton
        onClick={() => (rec ? stop() : record())}
        active={rec}
        className={rec ? 'animate-pulse !bg-accent !text-white !border-accent' : '!text-accent'}
        title="Record (R) — transcribe live input into the piano roll"
        aria-label="Record"
        data-testid="record"
      >{Icon.rec}<span className="ml-1.5">{rec ? 'Recording' : 'Record'}</span></IconButton>
      <IconButton onClick={() => stop()} title="Stop (Esc)" aria-label="Stop" data-testid="stop">{Icon.stop}</IconButton>
      <IconButton onClick={() => (status === 'playing' ? pause() : play())} active={status === 'playing'} disabled={rec || !hasNotes} title="Play / pause (Space)" aria-label={status === 'playing' ? 'Pause' : 'Play'} data-testid="play">
        {status === 'playing' ? Icon.pause : Icon.play}<span className="ml-1.5">{status === 'playing' ? 'Pause' : 'Play'}</span>
      </IconButton>

      <div className="mx-1 h-6 w-px bg-line" />
      <div className="px-3 h-8 rounded-md bg-black/40 border border-line flex items-center gap-3 tabular-nums" data-testid="clock">
        <span className="text-[15px] font-semibold w-[68px]">{formatClock(sec)}</span>
        <span className="text-muted text-[12px] w-[44px]">{bar}.{beat}</span>
      </div>

      <div className="flex items-center gap-1.5 ml-1">
        <Label>BPM</Label>
        <input
          value={bpmText} onChange={(e) => setBpmText(e.target.value)} onBlur={commitBpm} onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget.blur())}
          disabled={rec} className="w-14 h-8 bg-black/40 border border-line rounded-md text-center text-[13px] tabular-nums outline-none focus:border-accent/60" aria-label="Tempo" data-testid="bpm"
        />
        <select
          value={`${ts.beats}/${ts.unit}`} disabled={rec}
          onChange={(e) => { const [b, u] = e.target.value.split('/').map(Number); useProject.getState().setTimeSig({ beats: b, unit: u }); }}
          className="h-8 bg-black/40 border border-line rounded-md px-1.5 text-[12px] outline-none" aria-label="Time signature"
        >
          {['4/4', '3/4', '2/4', '6/8', '5/4', '7/8', '12/8'].map((t) => <option key={t}>{t}</option>)}
        </select>
        <IconButton active={metronome} onClick={() => setMetronome(!metronome)} title="Metronome click while recording">♪ Click</IconButton>
      </div>

      <div className="mx-1 h-6 w-px bg-line" />
      <IconButton onClick={() => useProject.getState().undo()} disabled={!canUndo || rec} title="Undo (Ctrl+Z)" aria-label="Undo">{Icon.undo}</IconButton>
      <IconButton onClick={() => useProject.getState().redo()} disabled={!canRedo || rec} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">{Icon.redo}</IconButton>
      <IconButton danger onClick={clearAll} disabled={!hasNotes || rec} title="Clear recording" aria-label="Clear">{Icon.trash}<span className="ml-1.5">Clear</span></IconButton>

      <div className="flex-1" />
      <Menu label="File">
        {(close) => (<>
          <Item onClick={() => { exportMidiFile(); close(); }} hint=".mid">Export MIDI</Item>
          <Item onClick={() => { void exportAudioFile('piano'); close(); }} hint=".wav">Export audio (rendered piano)</Item>
          <Item onClick={() => { void exportAudioFile('take'); close(); }} hint={takeAudio ? 'last take' : 'none yet'}>Export recorded take</Item>
          <Sep />
          <FilePick accept=".mid,.midi,audio/midi" onFile={importMidiFile} close={close}>Import MIDI…</FilePick>
          <FilePick accept="audio/*" onFile={transcribeFile} close={close}>Transcribe audio file…</FilePick>
          <Sep />
          <Item onClick={() => { saveProjectFile(); close(); }} hint=".json">Save project</Item>
          <FilePick accept=".json,application/json" onFile={openProjectFile} close={close}>Open project…</FilePick>
          <Sep />
          <Item onClick={() => { loadDemoSequence(); close(); }}>Load demo MIDI sequence</Item>
        </>)}
      </Menu>
    </div>
  );
}
