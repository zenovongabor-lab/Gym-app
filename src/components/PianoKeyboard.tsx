import { useCanvas } from '../lib/useCanvas';
import { useLive } from '../store/live';
import { C } from '../lib/theme';
import { isBlackKey, MAX_MIDI, MIN_MIDI, octaveOf, pitchClass } from '../lib/music';
import { auditionNote } from '../app/studio';

const WHITE_COUNT = Array.from({ length: MAX_MIDI - MIN_MIDI + 1 }, (_, i) => MIN_MIDI + i).filter((m) => !isBlackKey(m)).length; // 52

function whiteIndex(m: number) {
  let n = 0;
  for (let k = MIN_MIDI; k < m; k++) if (!isBlackKey(k)) n++;
  return n;
}

interface KeyRect { midi: number; x: number; w: number; h: number; black: boolean; }
function layout(w: number, h: number): KeyRect[] {
  const ww = w / WHITE_COUNT, bw = ww * 0.62, bh = h * 0.62;
  const out: KeyRect[] = [];
  for (let m = MIN_MIDI; m <= MAX_MIDI; m++) {
    if (!isBlackKey(m)) out.push({ midi: m, x: whiteIndex(m) * ww, w: ww, h, black: false });
  }
  for (let m = MIN_MIDI; m <= MAX_MIDI; m++) {
    if (isBlackKey(m)) out.push({ midi: m, x: whiteIndex(m) * ww - bw / 2, w: bw, h: bh, black: true });
  }
  return out;
}

/** 88-key keyboard (A0–C8). Red keys = notes currently detected / playing. Click a key to hear it. */
export function PianoKeyboard() {
  const { ref } = useCanvas((ctx, w, h) => {
    const { active } = useLive.getState();
    ctx.clearRect(0, 0, w, h);
    const keys = layout(w, h);
    for (const k of keys) {
      if (k.black) continue;
      const v = active[k.midi];
      ctx.fillStyle = v ? C.accent : C.keyWhite;
      ctx.fillRect(k.x + 0.5, 0, k.w - 1, k.h);
      if (v) { ctx.fillStyle = `rgba(255,255,255,${0.1 + 0.25 * (v / 127)})`; ctx.fillRect(k.x + 0.5, 0, k.w - 1, k.h * 0.35); }
      if (pitchClass(k.midi) === 0) {
        ctx.fillStyle = v ? '#fff' : '#6b7080';
        ctx.font = '600 10px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`C${octaveOf(k.midi)}`, k.x + k.w / 2, h - 6);
      }
    }
    for (const k of keys) {
      if (!k.black) continue;
      const v = active[k.midi];
      ctx.fillStyle = v ? C.accent : C.keyBlack;
      ctx.beginPath();
      ctx.roundRect(k.x, 0, k.w, k.h, [0, 0, 3, 3]);
      ctx.fill();
      if (!v) { ctx.fillStyle = 'rgba(255,255,255,0.07)'; ctx.fillRect(k.x + 2, 0, k.w - 4, k.h - 6); }
    }
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, 1);
  }, [useLive]);

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const hit = layout(r.width, r.height).sort((a, b) => Number(b.black) - Number(a.black)).find((k) => x >= k.x && x < k.x + k.w && y < k.h);
    if (!hit) return;
    auditionNote(hit.midi);
    const prev = useLive.getState().active;
    useLive.getState().setActive({ ...prev, [hit.midi]: 100 });
    setTimeout(() => { const a = { ...useLive.getState().active }; delete a[hit.midi]; useLive.getState().setActive(a); }, 350);
  };

  return <canvas ref={ref} onPointerDown={onDown} className="block w-full h-[92px] cursor-pointer" aria-label="Piano keyboard" />;
}
