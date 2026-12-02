import { useMemo } from 'react';
import { useLive } from '../store/live';
import { useAudio } from '../store/audio';
import { useTransport } from '../store/transport';
import { recognizeChord } from '../music/ChordRecognizer';
import { noteName, pcName } from '../lib/music';

export function ChordDisplay() {
  const active = useLive((s) => s.active);
  const status = useAudio((s) => s.status);
  const tr = useTransport((s) => s.status);
  const midis = useMemo(() => Object.keys(active).map(Number).sort((a, b) => a - b), [active]);
  const chord = useMemo(() => recognizeChord(midis, midis.map((m) => active[m])), [midis, active]);
  const hint = tr === 'playing' ? 'Playback' : status === 'listening' ? 'Listening' : 'Input off';

  return (
    <div className="flex items-end gap-5 px-4 pt-2 pb-1.5 h-[64px]">
      <div className="min-w-[190px]">
        <div className="text-[10px] uppercase tracking-[0.18em] text-muted flex items-center gap-1.5">
          <span className={`inline-block w-1.5 h-1.5 rounded-full ${status === 'listening' || tr === 'playing' ? 'bg-accent animate-pulse' : 'bg-line'}`} />
          Chord · {hint}
        </div>
        <div className="text-[34px] leading-[38px] font-semibold tracking-tight tabular-nums" data-testid="chord-name">
          {chord ? chord.name : midis.length === 1 ? pcName(midis[0]) : '—'}
        </div>
      </div>
      <div className="flex-1 min-w-0 pb-1">
        <div className="text-xs text-muted truncate">
          {chord ? `${pcName(chord.root)} ${chord.quality}${chord.inversion ? ` · bass ${pcName(chord.bass)}` : ''}` : midis.length > 1 ? 'No chord match' : midis.length === 1 ? 'Single note' : 'Play something…'}
        </div>
        <div className="flex gap-1 mt-1 flex-wrap h-5 overflow-hidden" data-testid="active-notes">
          {midis.map((m) => (
            <span key={m} className="px-1.5 rounded bg-accent/15 text-accent text-[11px] font-medium leading-5 border border-accent/30">{noteName(m)}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
