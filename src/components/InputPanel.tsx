import { useEffect, useRef, useState } from 'react';
import { useAudio, type ChannelMode } from '../store/audio';
import { useLive } from '../store/live';
import { audioEngine } from '../engine/AudioEngine';
import { refreshDevices, selectDevice, setMode, startCapture, startListening, stopListening } from '../app/studio';
import { IconButton, Icon, Label } from './ui';

export function LevelMeter({ className = '' }: { className?: string }) {
  const fill = useRef<HTMLDivElement>(null);
  const peak = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let hold = -120;
    return useLive.subscribe((s) => {
      const pct = (db: number) => Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
      hold = Math.max(s.levelDb, hold - 1.2);
      if (fill.current) fill.current.style.width = `${pct(s.levelDb)}%`;
      if (peak.current) peak.current.style.left = `${pct(hold)}%`;
    });
  }, []);
  return (
    <div className={`relative h-2 rounded-full bg-black/60 border border-line overflow-hidden ${className}`} role="meter" aria-label="Input level">
      <div ref={fill} className="absolute inset-y-0 left-0 rounded-full" style={{ width: 0, background: 'linear-gradient(90deg,#3ecf8e 0%,#e8c547 70%,#ff4d5e 100%)', backgroundSize: '100vw 100%' }} />
      <div ref={peak} className="absolute top-0 bottom-0 w-px bg-white/70" style={{ left: 0 }} />
    </div>
  );
}

export function InputBar() {
  const status = useAudio((s) => s.status);
  const [open, setOpen] = useState(false);
  const listening = status === 'listening';
  const source = useAudio((s) => s.source);
  const mode = useAudio((s) => s.mode);
  return (
    <div className="flex items-center gap-2">
      <div className="flex rounded-md border border-line overflow-hidden" role="group" aria-label="Mode">
        {(['notes', 'ai', 'analyse', 'song'] as const).map((m) => (
          <button key={m} onClick={() => setMode(m)} data-testid={`mode-${m}`} title={m === 'notes' ? 'Instant notes for one instrument (piano roll, ~0.2 s delay)' : m === 'ai' ? 'AI transcription while it plays (any audio, ~3 s delay, voice NOT removed)' : m === 'analyse' ? 'BEST FOR SONGS: record the song, then the app removes the voice, transcribes the music and the voice separately, with exact timing' : 'Chord timeline for full songs'}
            className={`h-8 px-2.5 text-[12px] font-medium ${mode === m ? 'bg-accent/20 text-accent' : 'text-muted hover:text-fg'}`}>{m === 'notes' ? 'Live' : m === 'ai' ? 'AI Live' : m === 'analyse' ? 'Song' : 'Chords'}</button>
        ))}
      </div>
      <IconButton onClick={() => (listening && source === 'display' ? stopListening() : startCapture())} active={listening && source === 'display'} title="Capture a browser tab or system audio (e.g. Spotify) — you keep hearing it on your headphones" data-testid="capture">
        {listening && source === 'display' ? 'Capturing' : 'Capture audio'}
      </IconButton>
      <IconButton
        onClick={() => (listening && source === 'mic' ? stopListening() : (useAudio.getState().set({ source: 'mic' }), startListening()))}
        active={listening && source === 'mic'}
        title={listening ? 'Turn microphone off' : 'Turn microphone on'}
        data-testid="mic"
      >
        {Icon.mic}<span className="ml-1.5">{status === 'starting' ? 'Starting…' : listening && source === 'mic' ? 'Mic on' : 'Mic off'}</span>
      </IconButton>
      <LevelMeter className="w-28" />
      <div className="relative">
        <IconButton onClick={() => { setOpen(!open); void refreshDevices(); }} active={open}>Input ⚙</IconButton>
        {open && <InputPanel onClose={() => setOpen(false)} />}
      </div>
    </div>
  );
}

function Slider({ label, value, min, max, step, onChange, format }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format: (v: number) => string }) {
  return (
    <label className="block">
      <div className="flex justify-between"><Label>{label}</Label><span className="text-[11px] tabular-nums text-muted">{format(value)}</span></div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} className="w-full accent-[#ff4d5e]" />
    </label>
  );
}

function InputPanel({ onClose }: { onClose: () => void }) {
  const { devices, deviceId, channelMode, settings, status, error, channels, sampleRate, latencyMs } = useAudio();
  const ref = useRef<HTMLDivElement>(null);
  const [aiSens, setAiSens] = useState(audioEngine.aiSensitivity);
  const [refine, setRefine] = useState(audioEngine.refine);
  const [ghosts, setGhosts] = useState(audioEngine.ghosts);
  const removeVoice = useAudio((s) => s.removeVoice);
  const engine = useAudio((s) => s.engine);
  useEffect(() => {
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    setTimeout(() => window.addEventListener('mousedown', h));
    return () => window.removeEventListener('mousedown', h);
  }, [onClose]);
  const set = (p: Partial<typeof settings>) => { useAudio.getState().set({ settings: { ...settings, ...p } }); audioEngine.configure(p); };

  return (
    <div ref={ref} className="absolute right-0 top-9 z-50 w-[330px] rounded-lg border border-line bg-panel2 shadow-2xl p-4 space-y-3.5 text-[12px]">
      <div>
        <Label>Audio input device</Label>
        <select value={deviceId} onChange={(e) => void selectDevice(e.target.value)} className="mt-1 w-full h-8 bg-black/40 border border-line rounded-md px-2 outline-none" aria-label="Audio input device">
          {devices.length === 0 && <option value="">Default input (turn mic on to list devices)</option>}
          {devices.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
        </select>
      </div>
      <div className="flex gap-2 items-center">
        <Label>Channels</Label>
        {(['mix', 'left', 'right'] as ChannelMode[]).map((m) => (
          <IconButton key={m} active={channelMode === m} onClick={() => { useAudio.getState().set({ channelMode: m }); audioEngine.setChannelMode(m); }} className="!h-7 capitalize">{m === 'mix' ? 'Mono mix' : m}</IconButton>
        ))}
      </div>
      <div className="rounded-md border border-line p-2.5 space-y-2">
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={removeVoice} onChange={(e) => useAudio.getState().set({ removeVoice: e.target.checked })} className="accent-[#ff4d5e]" />
          <span><b>Song mode:</b> remove the voice first</span>
        </label>
        <label className="block">
          <Label>Neural transcription engine (AI Live &amp; Song)</Label>
          <select value={engine} onChange={(e) => { useAudio.getState().set({ engine: e.target.value as 'general' | 'piano', ...(e.target.value === 'piano' ? { removeVoice: false } : {}) }); audioEngine.setAiEngine(e.target.value as 'general' | 'piano'); }} className="mt-1 w-full h-8 bg-black/40 border border-line rounded-md px-2 outline-none" data-testid="engine">
            <option value="general">General — songs, bands, voice, any instrument</option>
            <option value="piano">Piano specialist — solo piano (most accurate)</option>
          </select>
        </label>
      </div>
      <Slider label="AI Notes sensitivity" value={aiSens} min={0} max={1} step={0.05} onChange={(v) => { setAiSens(v); audioEngine.setAiSensitivity(v); }} format={(v) => (v < 0.35 ? 'strict — few false notes' : v > 0.75 ? 'detect everything — many false notes' : 'balanced')} />
      <div className="rounded-md border border-line p-2.5 space-y-1.5">
        <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={refine} onChange={(e) => { setRefine(e.target.checked); audioEngine.setCleanup(e.target.checked, ghosts); }} className="accent-[#ff4d5e]" /><span>Snap note starts to the real attack</span></label>
        <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={ghosts} onChange={(e) => { setGhosts(e.target.checked); audioEngine.setCleanup(refine, e.target.checked); }} className="accent-[#ff4d5e]" /><span>Remove overtone ghost notes</span></label>
        <div className="text-[10px] text-muted">Switch these off to compare. They only affect the general neural engine.</div>
      </div>
      <Slider label="Live mode sensitivity" value={settings.sensitivity} min={0} max={1} step={0.05} onChange={(v) => set({ sensitivity: v })} format={(v) => (v < 0.35 ? 'strict' : v > 0.65 ? 'permissive' : 'balanced')} />
      <Slider label="Noise gate" value={settings.gateDb} min={-80} max={-30} step={1} onChange={(v) => set({ gateDb: v })} format={(v) => `${v} dBFS`} />
      <Slider label="Velocity trim" value={settings.gainDb} min={-12} max={12} step={1} onChange={(v) => set({ gainDb: v })} format={(v) => `${v > 0 ? '+' : ''}${v} dB`} />
      <label className="block">
        <Label>Analysis window (latency ↔ accuracy)</Label>
        <select value={settings.windowSize} onChange={(e) => set({ windowSize: parseInt(e.target.value) })} className="mt-1 w-full h-8 bg-black/40 border border-line rounded-md px-2 outline-none">
          <option value={4096}>Fast · 93 ms — melodies, single notes</option>
          <option value={8192}>Balanced · 186 ms — chords (default)</option>
          <option value={16384}>Precise · 372 ms — dense chords, bass</option>
        </select>
      </label>
      <label className="flex items-center justify-between">
        <Label>Tuning A4</Label>
        <input type="number" min={415} max={466} value={settings.a4} onChange={(e) => set({ a4: Math.max(415, Math.min(466, parseFloat(e.target.value) || 440)) })} className="w-20 h-7 bg-black/40 border border-line rounded-md text-center outline-none" />
      </label>
      <div className="text-[11px] text-muted leading-relaxed border-t border-line pt-2.5">
        {status === 'listening' ? `Capturing ${channels || '?'} ch @ ${sampleRate / 1000} kHz · input latency ≈ ${latencyMs} ms + analysis window.` : status === 'error' ? <span className="text-accent">{error}</span> : 'Microphone is off. Use a quiet room, no echo-cancelling headset, and place the mic near the instrument.'}
        <br />Browser DSP (AGC / echo / noise suppression) is disabled so harmonics stay intact.
      </div>
    </div>
  );
}
