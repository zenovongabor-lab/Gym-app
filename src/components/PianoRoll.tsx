import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useCanvas } from '../lib/useCanvas';
import { useProject, snapBeat } from '../store/project';
import { useLive } from '../store/live';
import { useTransport } from '../store/transport';
import { useView, KEY_W } from '../store/view';
import { C, noteColor, voiceColor } from '../lib/theme';
import { GRID_BEATS, type Note } from '../lib/types';
import { isBlackKey, MAX_MIDI, MIN_MIDI, noteName, octaveOf, pitchClass } from '../lib/music';
import { auditionNote, seek } from '../app/studio';

export const RULER_H = 26;
const ROWS = MAX_MIDI - MIN_MIDI + 1;
const EDGE = 7; // px: resize handle

const yOf = (midi: number, rowH: number, scrollY: number) => RULER_H + (MAX_MIDI - midi) * rowH - scrollY;
const midiAtY = (y: number, rowH: number, scrollY: number) => MAX_MIDI - Math.floor((y - RULER_H + scrollY) / rowH);
const xOf = (beat: number, ppb: number, scrollX: number) => KEY_W + beat * ppb - scrollX;
const beatAtX = (x: number, ppb: number, scrollX: number) => (x - KEY_W + scrollX) / ppb;

type Drag =
  | { kind: 'move' | 'resize'; anchor: number; startX: number; startY: number; orig: Map<number, Note>; moved: boolean }
  | { kind: 'band'; x0: number; y0: number; x1: number; y1: number; additive: boolean; base: Set<number> }
  | { kind: 'seek' }
  | null;

/** Interactive piano roll rendered on a single canvas (no per-note DOM). */
export function PianoRoll() {
  const scroller = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 400 });
  const drag = useRef<Drag>(null);
  const hoverCursor = useRef('default');

  const notes = useProject((s) => s.notes);
  const bpm = useProject((s) => s.bpm);
  const ppb = useView((s) => s.pxPerBeat);
  const rowH = useView((s) => s.rowH);
  // coarse (8-beat steps) so the scroll extent follows the cursor without re-rendering this component every frame
  const positionStep = useTransport((s) => Math.ceil(s.position / 8) * 8);

  // content size (scroll extents) --------------------------------------------------------
  const end = Math.max(positionStep, useMemo(() => notes.reduce((m, n) => Math.max(m, n.start + n.duration), 0), [notes]));
  const totalW = KEY_W + Math.max(size.w - KEY_W, (end + 24) * ppb);
  const totalH = RULER_H + ROWS * rowH;

  useLayoutEffect(() => {
    const el = scroller.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // frame the material: centre the pitch range of the notes (or middle C when empty) once the layout exists
  const frame = (list: Note[]) => {
    const el = scroller.current;
    if (!el) return;
    const { rowH } = useView.getState();
    let lo = 55, hi = 77;
    if (list.length) { lo = Math.min(...list.map((n) => n.midi)); hi = Math.max(...list.map((n) => n.midi)); }
    const centreY = (MAX_MIDI - (lo + hi) / 2) * rowH;
    el.scrollTop = Math.max(0, centreY - (el.clientHeight - RULER_H) / 2);
    el.scrollLeft = 0;
    useView.getState().setScroll(el.scrollLeft, el.scrollTop);
  };
  useEffect(() => { const id = requestAnimationFrame(() => frame(useProject.getState().notes)); return () => cancelAnimationFrame(id); }, []);
  // when a batch of notes appears outside of a live recording (import, file transcription, demo, project load), frame it
  const prevCount = useRef(0);
  useEffect(() => {
    const recording = useTransport.getState().status === 'recording';
    if (!recording && prevCount.current === 0 && notes.length > 0) requestAnimationFrame(() => frame(useProject.getState().notes));
    prevCount.current = notes.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes.length]);

  // keep the zoom anchored / bounded when zoom changes
  useEffect(() => { const el = scroller.current!; useView.getState().setScroll(el.scrollLeft, el.scrollTop); }, [ppb, rowH]);

  // follow cursor while recording / playing ------------------------------------------------
  useEffect(() => {
    return useTransport.subscribe((s, p) => {
      if (s.position === p.position || s.status === 'idle' || s.status === 'paused') return;
      const view = useView.getState();
      if (!view.follow) return;
      const el = scroller.current;
      if (!el) return;
      const cx = s.position * view.pxPerBeat;
      const viewW = el.clientWidth - KEY_W;
      if (cx - el.scrollLeft > viewW * 0.72 || cx < el.scrollLeft) el.scrollLeft = Math.max(0, cx - viewW * 0.72);
    });
  }, []);

  // bring newly detected notes into the vertical viewport while recording
  useEffect(() => {
    return useLive.subscribe((s, p) => {
      if (useTransport.getState().status !== 'recording' || !useView.getState().follow) return;
      const el = scroller.current;
      if (!el) return;
      for (const id of Object.keys(s.live)) {
        if (p.live[Number(id)]) continue;
        const m = s.live[Number(id)].midi, rh = useView.getState().rowH;
        const y = (MAX_MIDI - m) * rh;
        const margin = rh * 3;
        if (y < el.scrollTop + margin || y > el.scrollTop + el.clientHeight - RULER_H - margin) {
          el.scrollTo({ top: Math.max(0, y - (el.clientHeight - RULER_H) / 2), behavior: 'smooth' });
        }
      }
    });
  }, []);

  // ------------------------------------------------------------------ drawing
  const { ref: canvasRef } = useCanvas((ctx, w, h) => {
    const { notes, selection, grid, timeSig } = useProject.getState();
    const { pxPerBeat: P, rowH: R, scrollX: sx, scrollY: sy } = useView.getState();
    const { live, active } = useLive.getState();
    const { position, status } = useTransport.getState();

    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, w, h);

    // rows
    const first = Math.max(MIN_MIDI, midiAtY(h, R, sy)), last = Math.min(MAX_MIDI, midiAtY(RULER_H, R, sy));
    for (let m = first; m <= last; m++) {
      const y = yOf(m, R, sy);
      ctx.fillStyle = isBlackKey(m) ? C.rowBlack : C.rowWhite;
      ctx.fillRect(KEY_W, y, w - KEY_W, R);
      ctx.fillStyle = pitchClass(m) === 0 ? '#2a2e38' : C.lineSoft;
      ctx.fillRect(KEY_W, y + R - 1, w - KEY_W, 1);
    }

    // vertical grid: beats / bars / subdivisions
    const b0 = Math.max(0, Math.floor(beatAtX(KEY_W, P, sx))), b1 = Math.ceil(beatAtX(w, P, sx));
    let sub = GRID_BEATS[grid] || 0.25;
    while (sub * P < 7 && sub < 1) sub *= 2; // don't draw lines closer than 7px
    ctx.lineWidth = 1;
    for (let b = Math.floor(b0 / sub) * sub; b <= b1; b += sub) {
      const x = Math.round(xOf(b, P, sx)) + 0.5;
      if (x < KEY_W) continue;
      const isBeat = Math.abs(b - Math.round(b)) < 1e-6;
      const isBar = isBeat && Math.round(b) % timeSig.beats === 0;
      ctx.strokeStyle = isBar ? '#3a3f4b' : isBeat ? '#262a33' : '#1b1e25';
      ctx.beginPath(); ctx.moveTo(x, RULER_H); ctx.lineTo(x, h); ctx.stroke();
    }

    // notes
    const drawNote = (n: { midi: number; start: number; duration: number; velocity: number; track?: string }, sel: boolean, liveNote = false) => {
      const x = xOf(n.start, P, sx), y = yOf(n.midi, R, sy), nw = Math.max(3, n.duration * P - 1);
      if (x + nw < KEY_W || x > w || y + R < RULER_H || y > h) return;
      const x0 = Math.max(x, KEY_W);
      ctx.fillStyle = liveNote ? C.accentHot : n.track === 'voice' ? voiceColor(n.velocity, sel) : noteColor(n.velocity, sel);
      if (liveNote) { ctx.shadowColor = C.accent; ctx.shadowBlur = 12; }
      ctx.beginPath(); ctx.roundRect(x0, y + 1, nw - (x0 - x), R - 2, 3); ctx.fill();
      ctx.shadowBlur = 0;
      if (sel) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.lineWidth = 1; }
      else { ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x0 + 2, y + 2, Math.max(0, nw - (x0 - x) - 4), 1); }
      if (nw > 26 && R >= 11) {
        ctx.fillStyle = 'rgba(20,10,12,0.8)';
        ctx.font = `600 ${Math.min(10, R - 3)}px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'left';
        ctx.fillText(noteName(n.midi), Math.max(x, KEY_W) + 4, y + R / 2 + 3.5);
      }
    };
    for (const n of notes) drawNote(n, selection.has(n.id));
    const liveEnd = status === 'recording' ? position : 0;
    for (const l of Object.values(live)) drawNote({ midi: l.midi, start: l.start, duration: Math.max(0.02, liveEnd - l.start), velocity: l.velocity }, false, true);

    // key lane
    ctx.fillStyle = C.panel;
    ctx.fillRect(0, RULER_H, KEY_W, h - RULER_H);
    for (let m = first; m <= last; m++) {
      const y = yOf(m, R, sy);
      const on = active[m] !== undefined;
      const black = isBlackKey(m);
      ctx.fillStyle = on ? C.accent : black ? '#0f1013' : '#d9dce2';
      ctx.fillRect(0, y, black ? KEY_W * 0.62 : KEY_W - 1, R - 1);
      if (black) { ctx.fillStyle = on ? C.accent : '#cfd2d9'; ctx.fillRect(KEY_W * 0.62, y + R / 2 - 0.5, KEY_W * 0.38 - 1, 1); }
      if (pitchClass(m) === 0 || (R >= 16 && !black)) {
        ctx.fillStyle = on ? '#fff' : pitchClass(m) === 0 ? '#2b2f39' : '#8a8f9c';
        ctx.font = `${pitchClass(m) === 0 ? 700 : 500} 9px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'right';
        if (!black) ctx.fillText(`${noteName(m).replace(/\d+/, '')}${octaveOf(m)}`, KEY_W - 5, y + R / 2 + 3);
      }
    }
    ctx.fillStyle = C.line; ctx.fillRect(KEY_W - 1, RULER_H, 1, h);

    // ruler
    ctx.fillStyle = C.panel2; ctx.fillRect(0, 0, w, RULER_H);
    ctx.fillStyle = C.line; ctx.fillRect(0, RULER_H - 1, w, 1);
    ctx.font = '500 10px Inter, system-ui, sans-serif'; ctx.textAlign = 'left';
    for (let b = b0; b <= b1; b++) {
      const x = Math.round(xOf(b, P, sx)) + 0.5;
      if (x < KEY_W) continue;
      const bar = Math.floor(b / timeSig.beats) + 1, inBar = b % timeSig.beats;
      ctx.fillStyle = inBar === 0 ? '#5a606e' : '#343944';
      ctx.fillRect(x, inBar === 0 ? 6 : RULER_H - 8, 1, inBar === 0 ? RULER_H - 6 : 7);
      if (inBar === 0) { ctx.fillStyle = C.text; ctx.fillText(String(bar), x + 4, 15); }
      else if (P > 70) { ctx.fillStyle = C.muted; ctx.fillText(`${bar}.${inBar + 1}`, x + 3, 17); }
    }
    ctx.fillStyle = C.panel2; ctx.fillRect(0, 0, KEY_W - 1, RULER_H);
    ctx.fillStyle = C.muted; ctx.font = '600 9px Inter, system-ui, sans-serif'; ctx.fillText('BAR', 8, 16);

    // rubber band
    const d = drag.current;
    if (d && d.kind === 'band') {
      ctx.fillStyle = 'rgba(255,77,94,0.12)'; ctx.strokeStyle = C.accent;
      const rx = Math.min(d.x0, d.x1), ry = Math.min(d.y0, d.y1);
      ctx.fillRect(rx, ry, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
      ctx.strokeRect(rx + 0.5, ry + 0.5, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
    }

    // cursor
    const cx = xOf(position, P, sx);
    if (cx >= KEY_W && cx <= w) {
      ctx.fillStyle = status === 'recording' ? C.accent : C.cursor;
      ctx.fillRect(Math.round(cx), 0, 1.5, h);
      ctx.beginPath(); ctx.moveTo(cx - 5, 0); ctx.lineTo(cx + 6, 0); ctx.lineTo(cx + 0.5, 9); ctx.fill();
    }
  }, [useProject, useLive, useTransport, useView], [size.w, size.h]);

  // ------------------------------------------------------------------ interaction
  const local = (e: React.PointerEvent | React.MouseEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const hitNote = (x: number, y: number): { note: Note; edge: boolean } | null => {
    const { notes } = useProject.getState();
    const { pxPerBeat: P, rowH: R, scrollX: sx, scrollY: sy } = useView.getState();
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i];
      const nx = xOf(n.start, P, sx), nw = Math.max(3, n.duration * P - 1), ny = yOf(n.midi, R, sy);
      if (x >= nx && x <= nx + nw && y >= ny && y < ny + R) return { note: n, edge: x > nx + nw - Math.min(EDGE, nw * 0.4) };
    }
    return null;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const { x, y } = local(e);
    const view = useView.getState();
    const st = useProject.getState();
    if (useTransport.getState().status === 'recording') {
      if (y < RULER_H) return;
    }
    canvasRef.current!.setPointerCapture(e.pointerId);
    if (y < RULER_H && x >= KEY_W) { drag.current = { kind: 'seek' }; seek(beatAtX(x, view.pxPerBeat, view.scrollX)); return; }
    if (x < KEY_W) { const m = midiAtY(y, view.rowH, view.scrollY); if (m >= MIN_MIDI && m <= MAX_MIDI) auditionNote(m); return; }
    const hit = hitNote(x, y);
    if (hit) {
      const { note, edge } = hit;
      let sel = new Set(st.selection);
      if (e.shiftKey || e.metaKey || e.ctrlKey) { sel.has(note.id) ? sel.delete(note.id) : sel.add(note.id); }
      else if (!sel.has(note.id)) sel = new Set([note.id]);
      st.setSelection(sel);
      if (!sel.has(note.id)) return;
      st.beginEdit();
      const orig = new Map<number, Note>();
      for (const n of useProject.getState().notes) if (sel.has(n.id)) orig.set(n.id, { ...n });
      drag.current = { kind: edge ? 'resize' : 'move', anchor: note.id, startX: x, startY: y, orig, moved: false };
      if (!edge) auditionNote(note.midi, note.velocity, 0.35);
      return;
    }
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    drag.current = { kind: 'band', x0: x, y0: y, x1: x, y1: y, additive, base: additive ? new Set(st.selection) : new Set() };
    if (!additive) st.setSelection([]);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y } = local(e);
    const view = useView.getState();
    const d = drag.current;
    const st = useProject.getState();
    if (!d) {
      const hit = x > KEY_W && y > RULER_H ? hitNote(x, y) : null;
      const c = hit ? (hit.edge ? 'ew-resize' : 'grab') : x < KEY_W ? 'pointer' : y < RULER_H ? 'pointer' : 'crosshair';
      if (c !== hoverCursor.current) { hoverCursor.current = c; canvasRef.current!.style.cursor = c; }
      return;
    }
    if (d.kind === 'seek') { seek(beatAtX(x, view.pxPerBeat, view.scrollX)); return; }
    if (d.kind === 'band') {
      d.x1 = x; d.y1 = y;
      const bx0 = Math.min(d.x0, d.x1), bx1 = Math.max(d.x0, d.x1), by0 = Math.min(d.y0, d.y1), by1 = Math.max(d.y0, d.y1);
      const sel = new Set(d.base);
      for (const n of st.notes) {
        const nx = xOf(n.start, view.pxPerBeat, view.scrollX), nw = n.duration * view.pxPerBeat, ny = yOf(n.midi, view.rowH, view.scrollY);
        if (nx < bx1 && nx + nw > bx0 && ny < by1 && ny + view.rowH > by0) sel.add(n.id);
      }
      st.setSelection(sel);
      useView.setState({}); // repaint band
      return;
    }
    const anchor = d.orig.get(d.anchor)!;
    if (d.kind === 'move') {
      let dBeat = (x - d.startX) / view.pxPerBeat;
      const dMidi = Math.round(-(y - d.startY) / view.rowH);
      if (GRID_BEATS[st.grid]) dBeat = snapBeat(anchor.start + dBeat, st.grid) - anchor.start;
      let minStart = Infinity, minM = Infinity, maxM = -Infinity;
      d.orig.forEach((n) => { minStart = Math.min(minStart, n.start); minM = Math.min(minM, n.midi); maxM = Math.max(maxM, n.midi); });
      dBeat = Math.max(dBeat, -minStart);
      const dm = Math.max(MIN_MIDI - minM, Math.min(MAX_MIDI - maxM, dMidi));
      if (!d.moved && (Math.abs(dBeat) > 1e-9 || dm !== 0)) d.moved = true;
      if (!d.moved) return;
      st.mutate((all) => all.map((n) => {
        const o = d.orig.get(n.id);
        if (!o) return n;
        const start = o.start + dBeat;
        return { ...n, start, midi: o.midi + dm, rawStart: start, rawDuration: n.duration };
      }));
      if (dm !== 0) { const a = d.orig.get(d.anchor)!; const m = a.midi + dm; if (m !== (d as unknown as { lastAud?: number }).lastAud) { (d as unknown as { lastAud?: number }).lastAud = m; auditionNote(m, a.velocity, 0.25); } }
    } else {
      let dBeat = (x - d.startX) / view.pxPerBeat;
      if (GRID_BEATS[st.grid]) dBeat = snapBeat(anchor.start + anchor.duration + dBeat, st.grid) - (anchor.start + anchor.duration);
      const minDur = GRID_BEATS[st.grid] || 0.0625;
      if (!d.moved && Math.abs(dBeat) > 1e-9) d.moved = true;
      if (!d.moved) return;
      st.mutate((all) => all.map((n) => {
        const o = d.orig.get(n.id);
        if (!o) return n;
        const duration = Math.max(minDur, o.duration + dBeat);
        return { ...n, duration, rawDuration: duration, rawStart: n.start };
      }));
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    canvasRef.current?.releasePointerCapture(e.pointerId);
    useProject.getState().endEdit();
    drag.current = null;
    useView.setState({});
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { x, y } = local(e);
    if (x < KEY_W || y < RULER_H || useTransport.getState().status === 'recording') return;
    if (hitNote(x, y)) return;
    const view = useView.getState(), st = useProject.getState();
    const midi = midiAtY(y, view.rowH, view.scrollY);
    if (midi < MIN_MIDI || midi > MAX_MIDI) return;
    const g = GRID_BEATS[st.grid] || 0.25;
    let start = Math.max(0, beatAtX(x, view.pxPerBeat, view.scrollX));
    start = GRID_BEATS[st.grid] ? Math.floor(start / g) * g : start;
    st.checkpoint();
    const id = st.addNote({ midi, start, duration: Math.max(g, 0.25), velocity: 92 });
    st.setSelection([id]);
    auditionNote(midi, 92, 0.4);
  };

  // wheel: shift = horizontal, ctrl/cmd = zoom X, alt = zoom Y -------------------------------------
  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = scroller.current!;
    const view = useView.getState();
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const beatUnderMouse = beatAtX(mx, view.pxPerBeat, el.scrollLeft);
      const nz = Math.max(12, Math.min(800, view.pxPerBeat * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
      view.setZoomX(nz);
      requestAnimationFrame(() => { el.scrollLeft = Math.max(0, beatUnderMouse * nz - (mx - KEY_W)); });
    } else if (e.altKey) {
      e.preventDefault();
      view.setZoomY(view.rowH * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
    } else if (e.shiftKey) {
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    }
  };

  return (
    <div
      ref={scroller}
      className="relative flex-1 min-h-0 overflow-auto bg-bg"
      onScroll={(e) => useView.getState().setScroll(e.currentTarget.scrollLeft, e.currentTarget.scrollTop)}
      onWheel={onWheel}
      data-testid="piano-roll"
    >
      <div style={{ width: totalW, height: totalH, position: 'relative' }}>
        <canvas
          ref={canvasRef}
          style={{ position: 'sticky', top: 0, left: 0, width: size.w, height: size.h, display: 'block', touchAction: 'none' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onDoubleClick={onDoubleClick}
          data-bpm={bpm}
        />
      </div>
    </div>
  );
}
