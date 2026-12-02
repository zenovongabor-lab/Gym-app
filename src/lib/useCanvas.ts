import { useEffect, useRef } from 'react';

type Subscribable = { subscribe: (fn: () => void) => () => void };

/**
 * Canvas helper: DPR-aware sizing, and redraw-on-demand (coalesced into one rAF) whenever any of the given
 * stores change. `draw` reads fresh state through getState(), so React never re-renders for animation.
 */
export function useCanvas(
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  stores: Subscribable[],
  deps: unknown[] = [],
) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const invalidate = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    let raf = 0;
    const run = () => {
      raf = 0;
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawRef.current(ctx, w, h);
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(run); };
    invalidate.current = schedule;
    const unsubs = stores.map((s) => s.subscribe(schedule));
    const ro = new ResizeObserver(schedule);
    ro.observe(canvas);
    schedule();
    return () => { unsubs.forEach((u) => u()); ro.disconnect(); cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { ref, invalidate: () => invalidate.current() };
}
