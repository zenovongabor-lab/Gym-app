import { create } from 'zustand';

export interface LiveNote { id: number; midi: number; start: number; velocity: number; }

interface LiveState {
  /** keys currently sounding (from the microphone, playback or the on-screen keyboard) -> velocity */
  active: Record<number, number>;
  /** notes still being held during a recording (start in beats) */
  live: Record<number, LiveNote>;
  levelDb: number;
  setActive(a: Record<number, number>): void;
  setLive(l: Record<number, LiveNote>): void;
  setLevel(db: number): void;
}

export const useLive = create<LiveState>((set) => ({
  active: {}, live: {}, levelDb: -120,
  setActive: (active) => set({ active }),
  setLive: (live) => set({ live }),
  setLevel: (levelDb) => set({ levelDb }),
}));
