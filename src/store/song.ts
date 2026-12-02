import { create } from 'zustand';

export interface ChordSeg { start: number; end: number; name: string; }

interface SongState {
  /** chord being heard right now (null = none) */
  current: string | null;
  segments: ChordSeg[];
  /** seconds since take start (while recording) */
  time: number;
  set(p: Partial<Omit<SongState, 'set'>>): void;
}
export const useSong = create<SongState>((set) => ({ current: null, segments: [], time: 0, set: (p) => set(p) }));
