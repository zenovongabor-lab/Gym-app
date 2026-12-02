import { create } from 'zustand';
import { getSound, setSound, type SoundId } from '../playback/PianoSynth';

const KEY = 'chordlab.sound';
let initial: SoundId = 'grand';
try { initial = (localStorage.getItem(KEY) as SoundId) || 'grand'; } catch { /* ignore */ }
setSound(initial);

interface SoundState { id: SoundId; set(id: SoundId): void; }
export const useSound = create<SoundState>((set) => ({
  id: getSound(),
  set: (id) => { setSound(id); try { localStorage.setItem(KEY, id); } catch { /* ignore */ } set({ id }); },
}));
