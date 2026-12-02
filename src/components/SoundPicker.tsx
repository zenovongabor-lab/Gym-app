import { SOUND_LIST, SOUND_LABEL, type SoundId } from '../playback/PianoSynth';
import { useSound } from '../store/sound';
import { auditionNote } from '../app/studio';
import { Label } from './ui';

/** Choose the instrument used for playback, key clicks and rendered audio. */
export function SoundPicker() {
  const id = useSound((s) => s.id);
  return (
    <label className="flex items-center gap-1.5">
      <Label>Sound</Label>
      <select
        value={id} aria-label="Instrument sound" data-testid="sound"
        onChange={(e) => { useSound.getState().set(e.target.value as SoundId); [60, 64, 67].forEach((m, i) => setTimeout(() => auditionNote(m, 90, 0.9), i * 90)); }}
        className="h-8 bg-black/40 border border-line rounded-md px-1.5 text-[12px] outline-none max-w-[230px]"
        title={`${SOUND_LABEL(id)} — acoustic pianos use the Salamander Grand Piano recording (CC-BY 3.0, Alexander Holm)`}
      >
        {SOUND_LIST.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
      </select>
    </label>
  );
}
