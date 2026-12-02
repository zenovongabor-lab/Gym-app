import { create } from 'zustand';
import { DEFAULT_SETTINGS, type EngineSettings } from '../engine/events';

export type ChannelMode = 'mix' | 'left' | 'right';

interface AudioState {
  status: 'off' | 'starting' | 'listening' | 'error';
  error: string | null;
  devices: { id: string; label: string }[];
  deviceId: string;
  channels: number;
  channelMode: ChannelMode;
  source: 'mic' | 'display';
  mode: 'notes' | 'song' | 'ai' | 'analyse';
  sampleRate: number;
  settings: EngineSettings;
  /** Song analysis: run the voice-removal step first (turn off for solo piano / instrumentals) */
  removeVoice: boolean;
  /** which model transcribes in Song mode */
  engine: 'general' | 'piano';
  latencyMs: number;
  set(p: Partial<Omit<AudioState, 'set'>>): void;
}

export const useAudio = create<AudioState>((set) => ({
  status: 'off', error: null, devices: [], deviceId: '', channels: 0, channelMode: 'mix', source: 'mic', mode: 'notes', sampleRate: 0,
  settings: DEFAULT_SETTINGS, latencyMs: 0, removeVoice: true, engine: 'general',
  set: (p) => set(p),
}));
