import { create } from 'zustand';

export type TransportStatus = 'idle' | 'recording' | 'playing' | 'paused';

interface TransportState {
  status: TransportStatus;
  /** playhead / recording cursor in beats */
  position: number;
  metronome: boolean;
  /** beat at which the current take started */
  takeStart: number;
  /** last take's raw audio (for audio export) */
  takeAudio: Blob | null;
  message: string | null;
  set(p: Partial<Omit<TransportState, 'set'>>): void;
}

export const useTransport = create<TransportState>((set) => ({
  status: 'idle', position: 0, metronome: false, takeStart: 0, takeAudio: null, message: null,
  set: (p) => set(p),
}));
