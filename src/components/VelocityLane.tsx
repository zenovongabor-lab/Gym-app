import { useRef } from 'react';
import { useCanvas } from '../lib/useCanvas';
import { useProject } from '../store/project';
import { useLive } from '../store/live';
import { useTransport } from '../store/transport';
import { useView, KEY_W } from '../store/view';
import { C, noteColor, voiceColor } from '../lib/theme';
import type { Note } from '../lib/types';

const PAD_T = 14, PAD_B = 6, BAR_W = 4;

/** Velocity bars aligned with the piano roll. Chord tones that start together are fanned out side by side. */
function layoutBars(notes: Note[]) {
  const groups = new Map<number, Note[]>();
  for (const n of notes) {
    const key = Math.round(n.start * 64);
    const g = groups.get(key);
    g ? g.push(n) : groups.set(key, [n]);
  }
  const out: { note: Note; off: number }[] = [];
  for (const g of groups.values()) {
    g.sort((a, b) => a.midi - b.midi);
    g.forEach((note, i) => out.push({ note, off: i * (BAR_W + 1) }));
  }
  return out;
}

export function VelocityLane() {
  const dragId = useRef<number | null>(null);
  const cache = useRef<{ rev: number; bars: { note: Note; off: number }[] }>({ rev: -1, bars: [] });

  const bars = () => {
    const st = useProject.getState();
    if (cache.current.rev !== st.revision) cache.current = { rev: st.revision, bars: layoutBars(st.notes) };
    return cache.current.bars;
  };

  const { ref } = useCanvas((ctx, w, h) => {
    const { selection } = useProject.getState();
    const { pxPerBeat: P, scrollX: sx } = useView.getState();
    const { live } = useLive.getState();
    const { position, status } = useTransport.getState();
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, w, h);
    const innerH = h - PAD_T - PAD_B;
    // guides
    ctx.font = '500 9px Inter, system-ui, sans-serif'; ctx.textAlign = 'right';
    for (const v of [0, 32, 64, 96, 127]) {
      const y = PAD_T + innerH * (1 - v / 127);
      ctx.fillStyle = v === 0 ? '#2a2e38' : '#16181e';
      ctx.fillRect(KEY_W, Math.round(y), w - KEY_W, 1);
      if (v && v < 127) { ctx.fillStyle = '#4a4f5c'; ctx.fillText(String(v), KEY_W - 6, y + 3); }
    }
    for (const { note: n, off } of bars()) {
      const x = KEY_W + n.start * P - sx + off;
      if (x < KEY_W - BAR_W || x > w) continue;
      const bh = Math.max(2, innerH * (n.velocity / 127));
      const sel = selection.has(n.id);
      ctx.fillStyle = n.track === 'voice' ? voiceColor(n.velocity, sel) : noteColor(n.velocity, sel);
      ctx.fillRect(Math.round(Math.max(KEY_W, x)), PAD_T + innerH - bh, BAR_W, bh);
      ctx.fillStyle = sel ? '#fff' : 'rgba(255,255,255,0.35)';
      ctx.fillRect(Math.round(Math.max(KEY_W, x)), PAD_T + innerH - bh, BAR_W, 2);
    }
    const lv = Object.values(live).sort((a, b) => a.midi - b.midi);
    lv.forEach((l, i) => {
      const x = KEY_W + l.start * P - sx + i * (BAR_W + 1);
      if (x < KEY_W - BAR_W || x > w) return;
      const bh = Math.max(2, innerH * (l.velocity / 127));
      ctx.fillStyle = C.accentHot;
      ctx.fillRect(Math.round(Math.max(KEY_W, x)), PAD_T + innerH - bh, BAR_W, bh);
    });
    ctx.fillStyle = C.panel; ctx.fillRect(0, 0, KEY_W - 1, h);
    ctx.fillStyle = C.line; ctx.fillRect(KEY_W - 1, 0, 1, h);
    ctx.fillStyle = C.muted; ctx.font = '600 9px Inter, system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('VELOCITY', 8, 12);
    ctx.fillStyle = '#4a4f5c'; ctx.textAlign = 'right';
    for (const v of [32, 64, 96]) ctx.fillText(String(v), KEY_W - 6, PAD_T + innerH * (1 - v / 127) + 3);
    const cx = KEY_W + position * P - sx;
    if (cx >= KEY_W && cx <= w) { ctx.fillStyle = status === 'recording' ? C.accent : C.cursor; ctx.fillRect(Math.round(cx), 0, 1.5, h); }
  }, [useProject, useLive, useTransport, useView]);

  const velAt = (y: number, h: number) => Math.max(1, Math.min(127, Math.round(((h - PAD_B - y) / (h - PAD_T - PAD_B)) * 127)));

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const { pxPerBeat: P, scrollX: sx } = useView.getState();
    let best: { note: Note; d: number } | null = null;
    for (const { note: n, off } of bars()) {
      const bx = KEY_W + n.start * P - sx + off + BAR_W / 2;
      const d = Math.abs(bx - x);
      if (d <= BAR_W + 2 && (!best || d < best.d)) best = { note: n, d };
    }
    if (!best) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const st = useProject.getState();
    if (!st.selection.has(best.note.id)) st.setSelection([best.note.id]);
    dragId.current = best.note.id;
    st.beginEdit();
    setVel(velAt(y, r.height));
  };
  const setVel = (v: number) => {
    const st = useProject.getState();
    const sel = st.selection;
    st.mutate((all) => all.map((n) => (sel.has(n.id) ? { ...n, velocity: v } : n)));
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragId.current === null) return;
    const r = e.currentTarget.getBoundingClientRect();
    setVel(velAt(e.clientY - r.top, r.height));
  };
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragId.current === null) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    dragId.current = null;
    useProject.getState().endEdit();
  };

  return <canvas ref={ref} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} className="block w-full h-[96px] border-t border-line" aria-label="Velocity lane" />;
}
