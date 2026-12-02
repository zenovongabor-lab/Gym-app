import { create } from 'zustand';
import { getSound, setSound, loadSamples, SOUND_LIST, type SoundId } from '../playback/PianoSynth';

const KEY = 'chordlab.sound';
let initial: SoundId = 'concert';
try { initial = (localStorage.getItem(KEY) as SoundId) || 'concert'; } catch { /* ignore */ }
if (!SOUND_LIST.some((x) => x.id === initial)) initial = 'concert'; // older saved choice no longer exists
setSound(initial);
void loadSamples();

interface SoundState { id: SoundId; set(id: SoundId): void; }
export const useSound = create<SoundState>((set) => ({
  id: getSound(),
  set: (id) => { setSound(id); try { localStorage.setItem(KEY, id); } catch { /* ignore */ } set({ id }); },
}));
