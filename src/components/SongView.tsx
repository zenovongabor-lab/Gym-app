import { useEffect, useRef } from 'react';
import { useSong } from '../store/song';
import { useTransport } from '../store/transport';
import { useAudio } from '../store/audio';
import { IconButton } from './ui';
import { formatClock } from '../lib/music';
import { flashMessage, playChord, playProgression, stopProgression } from '../app/studio';

/** Song mode: live chord + a scrolling chord timeline (for full mixes like Spotify tracks). */
export function SongView() {
  const { current, segments, time } = useSong();
  const status = useTransport((s) => s.status);
  const source = useAudio((s) => s.source);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => { if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth; }, [segments.length, time]);
  const PX = 70; // px per second
  const total = Math.max(time, segments.at(-1)?.end ?? 0) + 4;
  const text = segments.map((s) => `${formatClock(s.start)}  ${s.name}`).join('\n');

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-bg">
      <div className="px-6 pt-6 pb-3 flex items-end gap-8">
        <div>
          <div className="text-[10px] uppercase tracking-[0.18em] text-muted">Now playing chord · song mode</div>
          <div className="text-[84px] leading-[88px] font-semibold tracking-tight" data-testid="song-chord">{current ?? '—'}</div>
        </div>
        <div className="text-[12px] text-muted max-w-md pb-3 leading-relaxed">
          {status === 'recording' ? 'Recording the chord timeline…' : 'Press Record to log chords while the song plays.'}{' '}
          {source === 'display' ? 'Capturing shared audio — you still hear it on your headphones.' : 'Using microphone input.'}
        </div>
        <div className="flex-1" />
        <IconButton disabled={!segments.length} onClick={() => playProgression(segments.map((sg) => ({ name: sg.name, beats: Math.max(1, (sg.end - sg.start) / 0.5) * 0.5 * 2 })), 120)}>▶ Play chords</IconButton>
        <IconButton onClick={stopProgression}>■</IconButton>
        <IconButton disabled={!segments.length} onClick={() => { void navigator.clipboard?.writeText(text); flashMessage('Chord list copied.'); }}>Copy chord list</IconButton>
      </div>
      <div ref={scroller} className="flex-1 min-h-0 overflow-x-auto overflow-y-hidden border-t border-line relative">
        <div className="relative h-full" style={{ width: Math.max(total * PX, 600) }}>
          {Array.from({ length: Math.ceil(total / 5) }, (_, i) => (
            <div key={i} className="absolute top-0 bottom-0 border-l border-line/60 text-[10px] text-muted pl-1 pt-1" style={{ left: i * 5 * PX }}>{formatClock(i * 5)}</div>
          ))}
          {segments.map((sg, i) => (
            <button key={i} onClick={() => playChord(sg.name)} className="absolute top-10 h-[84px] rounded-lg bg-accent/20 hover:bg-accent/30 border border-accent/50 px-2 py-1 overflow-hidden text-left"
              style={{ left: sg.start * PX, width: Math.max(34, (sg.end - sg.start) * PX - 3) }}>
              <div className="text-[18px] font-semibold">{sg.name}</div>
              <div className="text-[10px] text-muted">{formatClock(sg.start)}</div>
            </button>
          ))}
          {status === 'recording' && <div className="absolute top-0 bottom-0 w-px bg-accent" style={{ left: time * PX }} />}
        </div>
      </div>
    </div>
  );
}
