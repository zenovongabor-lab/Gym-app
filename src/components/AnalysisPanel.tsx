import { useEffect, useMemo, useState } from 'react';
import { useProject } from '../store/project';
import { useTransport } from '../store/transport';
import { analyseProgression, detectKey, detectScale, estimateTempo, estimateTimeSignature } from '../music/Analysis';
import { setTempo } from '../app/studio';
import { IconButton, Label } from './ui';

/** Key / scale / tempo / meter / progression. Computed off the committed notes, debounced so recording stays smooth. */
export function AnalysisPanel() {
  const notes = useProject((s) => s.notes);
  const bpm = useProject((s) => s.bpm);
  const ts = useProject((s) => s.timeSig);
  const recording = useTransport((s) => s.status === 'recording');
  const [snap, setSnap] = useState(notes);
  useEffect(() => {
    const t = setTimeout(() => setSnap(notes), recording ? 1500 : 250);
    return () => clearTimeout(t);
  }, [notes, recording]);

  const a = useMemo(() => {
    const an = snap.map((n) => ({ midi: n.midi, start: n.start, duration: n.duration, velocity: n.velocity }));
    const key = detectKey(an);
    return {
      key, scale: detectScale(an, key), tempo: estimateTempo(an, bpm), meter: estimateTimeSignature(an),
      prog: analyseProgression(an, ts.beats, key),
    };
  }, [snap, bpm, ts.beats]);

  const pct = (c: number) => `${Math.round(c * 100)}%`;
  const Stat = ({ label, value, sub }: { label: string; value: string; sub?: string }) => (
    <div className="min-w-[120px]">
      <Label>{label}</Label>
      <div className="text-[15px] font-semibold leading-6" data-testid={`an-${label.toLowerCase().replace(/\s/g, '-')}`}>{value}</div>
      {sub && <div className="text-[10px] text-muted">{sub}</div>}
    </div>
  );

  return (
    <div className="flex gap-6 px-4 py-2.5 border-t border-line bg-panel/80 items-start overflow-x-auto">
      <Stat label="Key" value={a.key?.name ?? '—'} sub={a.key ? `confidence ${pct(a.key.confidence)}` : 'needs more notes'} />
      <div className="min-w-[200px]">
        <Label>Scale</Label>
        <div className="text-[15px] font-semibold leading-6">{a.scale?.name ?? '—'}</div>
        <div className="text-[10px] text-muted">{a.scale ? a.scale.notes.join(' ') : ''}</div>
      </div>
      <div className="min-w-[170px]">
        <Label>Tempo (estimated)</Label>
        <div className="flex items-center gap-2">
          <div className="text-[15px] font-semibold leading-6">{a.tempo ? `${a.tempo.bpm} BPM` : '—'}</div>
          {a.tempo && Math.abs(a.tempo.bpm - bpm) > 1 && (
            <IconButton className="!h-6 !text-[10px]" onClick={() => setTempo(a.tempo!.bpm, true)} title="Set project tempo and re-fit the grid; notes keep their real-time positions">Fit grid</IconButton>
          )}
        </div>
        <div className="text-[10px] text-muted">{a.tempo ? `confidence ${pct(a.tempo.confidence)} · project ${Math.round(bpm * 10) / 10}` : 'needs ≥ 6 notes'}</div>
      </div>
      <div className="min-w-[110px]">
        <Label>Time signature</Label>
        <div className="flex items-center gap-2">
          <div className="text-[15px] font-semibold leading-6">{a.meter?.label ?? '—'}</div>
          {a.meter && a.meter.beats !== ts.beats && (
            <IconButton className="!h-6 !text-[10px]" onClick={() => useProject.getState().setTimeSig({ beats: a.meter!.beats, unit: a.meter!.unit })}>Use</IconButton>
          )}
        </div>
        <div className="text-[10px] text-muted">{a.meter ? `confidence ${pct(a.meter.confidence)}` : 'needs more bars'}</div>
      </div>
      <div className="flex-1 min-w-[260px]">
        <Label>Progression</Label>
        <div className="flex gap-1.5 mt-0.5 flex-wrap" data-testid="progression">
          {a.prog.length === 0 && <span className="text-muted text-[12px] leading-6">—</span>}
          {a.prog.slice(0, 24).map((p, i) => (
            <div key={i} className="rounded-md border border-line bg-black/30 px-2 py-0.5 text-center">
              <div className="text-[13px] font-semibold leading-4">{p.chord.name}</div>
              {p.roman && <div className="text-[10px] text-accent leading-3">{p.roman}</div>}
            </div>
          ))}
          {a.prog.length > 24 && <span className="text-muted text-[11px] self-center">+{a.prog.length - 24} more</span>}
        </div>
      </div>
    </div>
  );
}
