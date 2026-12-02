import { useEffect } from 'react';
import { PianoKeyboard } from './components/PianoKeyboard';
import { ChordDisplay } from './components/ChordDisplay';
import { PianoRoll } from './components/PianoRoll';
import { VelocityLane } from './components/VelocityLane';
import { RecordingController } from './components/RecordingController';
import { InputBar } from './components/InputPanel';
import { EditToolbar } from './components/EditToolbar';
import { SongView } from './components/SongView';
import { useAudio } from './store/audio';
import { SoundPicker } from './components/SoundPicker';
import './store/sound';
import { Updater } from './components/Updater';
import { AnalysisPanel } from './components/AnalysisPanel';
import { useProject } from './store/project';
import { useTransport } from './store/transport';
import { GRID_BEATS } from './lib/types';
import { initStudio, record, rewind, stop, togglePlay } from './app/studio';
import { MAX_MIDI, MIN_MIDI } from './lib/music';

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) { if (!(t as HTMLInputElement).type || (t as HTMLInputElement).type === 'range') { /* fallthrough for sliders */ } else return; }
      const st = useProject.getState();
      const mod = e.ctrlKey || e.metaKey;
      const rec = useTransport.getState().status === 'recording';
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (!rec) e.shiftKey ? st.redo() : st.undo(); }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); if (!rec) st.redo(); }
      else if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); st.selectAll(); }
      else if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        const sel = st.notes.filter((n) => st.selection.has(n.id));
        if (sel.length) {
          st.checkpoint();
          const span = Math.max(...sel.map((n) => n.start + n.duration)) - Math.min(...sel.map((n) => n.start));
          st.addNotes(sel.map((n) => ({ ...n, id: 0, start: n.start + span, rawStart: n.rawStart + span })));
        }
      }
      else if (e.key === 'Delete' || e.key === 'Backspace') { if (!rec) { e.preventDefault(); st.deleteSelected(); } }
      else if (e.key === ' ') { e.preventDefault(); if (!rec) togglePlay(); else void stop(); }
      else if (e.key === 'r' || e.key === 'R') { if (!mod) { e.preventDefault(); rec ? void stop() : void record(); } }
      else if (e.key === 'Escape') { void stop(); }
      else if (e.key === 'Home') { rewind(); }
      else if (e.key.startsWith('Arrow') && st.selection.size && !rec) {
        e.preventDefault();
        const g = GRID_BEATS[st.grid] || 0.25;
        const dm = e.key === 'ArrowUp' ? (e.shiftKey ? 12 : 1) : e.key === 'ArrowDown' ? (e.shiftKey ? -12 : -1) : 0;
        const db = e.key === 'ArrowRight' ? g : e.key === 'ArrowLeft' ? -g : 0;
        st.beginEdit();
        st.mutate((all) => all.map((n) => {
          if (!st.selection.has(n.id)) return n;
          const midi = Math.max(MIN_MIDI, Math.min(MAX_MIDI, n.midi + dm));
          const start = Math.max(0, n.start + db);
          return { ...n, midi, start, rawStart: start };
        }));
        st.endEdit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function Toast() {
  const msg = useTransport((s) => s.message);
  if (!msg) return null;
  return <div role="status" className="fixed bottom-[150px] left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-panel2 border border-line shadow-2xl text-[12px]">{msg}</div>;
}

export default function App() {
  useEffect(() => initStudio(), []);
  useShortcuts();
  const empty = useProject((s) => s.notes.length === 0);
  const audioMode = useAudio((s) => s.mode);
  const song = audioMode === 'song';
  return (
    <div className="h-full flex flex-col">
      <header className="flex items-center gap-4 px-4 py-2 border-b border-line bg-panel">
        <div className="flex items-center gap-2 mr-1">
          <div className="w-6 h-6 rounded-md bg-accent grid place-items-center">
            <svg width="14" height="14" viewBox="0 0 14 14"><rect x="1" y="2" width="7" height="2.5" rx=".8" fill="#fff" /><rect x="5" y="5.7" width="8" height="2.5" rx=".8" fill="#fff" /><rect x="2" y="9.4" width="6" height="2.5" rx=".8" fill="#fff" /></svg>
          </div>
          <span className="font-semibold tracking-tight text-[15px]">ChordLab</span>
        </div>
        <div className="flex-1 min-w-0"><RecordingController /></div>
        <SoundPicker />
        <InputBar />
        <Updater />
      </header>
      <section className="bg-panel border-b border-line">
        <ChordDisplay />
        <PianoKeyboard />
      </section>
      {song ? <SongView /> : (<>
      <EditToolbar />
      <div className="relative flex-1 min-h-0 flex flex-col">
        <PianoRoll />
        {empty && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="text-center text-muted text-[13px] leading-relaxed max-w-sm">
              {audioMode === 'analyse' ? (<><div className="text-fg text-[15px] font-medium mb-1">Song analysis</div>1) click <b className="text-accent">Capture audio</b> · 2) press <b className="text-accent">Record</b> and play the song from its start · 3) press <b className="text-accent">Stop</b>.<br />The app removes the voice, then writes the music notes (red) and the voice notes (blue) at their exact times. You can also use <b>File ▸ Transcribe audio file</b>.</>) : (<><div className="text-fg text-[15px] font-medium mb-1">Play something.</div>Press <b className="text-accent">Record</b> (or <kbd className="px-1 border border-line rounded">R</kbd>), then play an instrument near your microphone. Notes appear here live; chords are named above the keyboard.</>)}
            </div>
          </div>
        )}
      </div>
      <VelocityLane />
      <AnalysisPanel />
      </>)}
      <Toast />
    </div>
  );
}
