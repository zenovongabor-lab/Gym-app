import { create } from 'zustand';

interface ViewState {
  pxPerBeat: number;
  rowH: number;
  scrollX: number;
  scrollY: number;
  follow: boolean;
  setZoomX(v: number): void;
  setZoomY(v: number): void;
  setScroll(x: number, y: number): void;
  setFollow(v: boolean): void;
}

export const KEY_W = 56; // width of the key lane at the left of the roll / velocity lane
export const useView = create<ViewState>((set) => ({
  pxPerBeat: 90, rowH: 14, scrollX: 0, scrollY: 0, follow: true,
  setZoomX: (v) => set({ pxPerBeat: Math.max(12, Math.min(800, v)) }),
  setZoomY: (v) => set({ rowH: Math.max(7, Math.min(32, v)) }),
  setScroll: (scrollX, scrollY) => set({ scrollX, scrollY }),
  setFollow: (follow) => set({ follow }),
}));
