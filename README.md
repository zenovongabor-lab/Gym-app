# ChordLab — real-time audio → MIDI transcription studio

Play an instrument near your microphone and ChordLab **listens, detects the individual notes live, draws them in a
piano roll and names the chord** above an 88-key keyboard. Everything runs in the browser — no server, no upload.

## Install the desktop app (Windows)
**Easiest:** GitHub ▸ *Actions* ▸ *Build desktop app* ▸ latest run ▸ download the **ChordLab-Windows** artifact → run the `ChordLab Setup … .exe` installer
(the workflow builds it on a Windows machine; it also runs on every push, or start it with *Run workflow*).

**From source:** install Node 22, then
```
npm install
npm run app          # builds and opens the native ChordLab window
npm run dist:win     # on Windows: produces release/ChordLab Setup x.y.z.exe (+ portable .exe)
```
Browser dev mode: `npm run dev` → http://localhost:5173. Tests: `npm test`.

In the desktop app, **Capture audio** records *all system audio* (WASAPI loopback) with no picker: play Spotify, click Capture, and you keep
hearing it on your headphones while ChordLab transcribes it.

## Piano sounds & credits
The acoustic piano sounds play **recordings of a real concert grand**: the *Salamander Grand Piano* (Yamaha C5) by Alexander Holm,
licensed CC-BY 3.0 (https://creativecommons.org/licenses/by/3.0/); the files are in `public/samples/salamander/` with the author's README.
Bright, soft-felt, upright and honky-tonk are tone-shaped variants of the same recording. The two electric pianos are synthesized.

## Piano specialist engine
For solo piano, choose **Input ⚙ → Song mode transcription engine → Piano specialist**. It runs the model from Kong et al.,
*High-resolution Piano Transcription with Pedals by Regressing Onsets and Offsets Times* (arXiv:2010.01815), whose pretrained weights
(CC-BY-4.0, https://doi.org/10.5281/zenodo.4034264) are converted to ONNX unmodified by `scripts/export_piano_model.py` during the build.
On the synthetic chord/arpeggio test it found 20/20 notes with no extra notes and onsets within ~20 ms.

## Three engines (header toggle)
| Mode | Use it for | Delay | Output |
|---|---|---|---|
| **Live** | one instrument into a mic (piano, guitar, keys) | ~0.2 s | piano roll (DSP engine) |
| **AI Notes** | **anything**: full songs, band mixes, **vocals**, Spotify | ~3 s | piano roll (neural model, Spotify Basic Pitch) |
| **Chords** | following the harmony of a song | ~1 s | big chord + timeline |

*AI Notes* is the one that puts every pitched thing it hears (singing included) into the piano roll. It is also what `File ▸ Transcribe audio file` uses.
It runs fully offline: the model ships inside the app. For a whole song, transcribing a downloaded/recorded file gives the best results because the
model sees the full context.

> Honest accuracy note: no transcription system, including commercial ones, reaches 99 % on full mixes with drums, vocals and reverb. State-of-the-art
> neural models score roughly 70–90 % note F1 on clean recordings and less on dense pop. ChordLab uses the best openly available approach and every
> threshold is tunable; improving beyond this means source separation (vocals / bass / other stems) in front of the model — the next planned step.

## Song mode — chords from Spotify / any full song
1. Open the app in **Chrome or Edge** and switch the header toggle to **Song**.
2. Click **Capture audio**. In the picker choose the **Spotify Web Player tab** (tick *Also share tab audio*) or **Entire screen** (tick *Share system audio*, Windows) for the Spotify desktop app.
3. Press **Record** (or just watch the big live chord), then play the song. You keep hearing it on your headphones — the app receives the audio digitally.

Song mode uses a chromagram + chord-template matcher with hysteresis (not note tracking), so drums and vocals don't derail it
(synthetic pop test with drums + vocal-like melody: 90 % chord accuracy). Real mastered music is untested; expect best results on
clear harmonic material, and simple major/minor/7th/sus chords only.

## What is in it

| Area | Features |
|---|---|
| Keyboard | 88 keys (A0–C8), detected/played keys light red, octave labels, click a key to hear it, live chord name |
| Piano roll | canvas-rendered, grid + bar ruler, live growing notes, moving cursor, auto-scroll, h/v zoom, native scrollbars |
| Velocity lane | per-note bars aligned with the roll (chord tones fanned out), drag to edit velocity |
| Transport | Record · Stop · Play · Pause · Rewind · Undo/Redo · Clear · metronome click · BPM / time signature |
| Editing | drag, resize, multi-select (box / shift / `Ctrl+A`), delete, arrow-key nudge, `Ctrl+D` duplicate, double-click to add |
| Quantise | off / 1/4 / 1/8 / 1/16 / 1/32 grid + snapping, strength, swing, optional length quantise, **non-destructive revert** |
| Musical analysis | chord (maj, min, dim, aug, sus2/4, maj7, m7, 7, dim7, m7b5, 6, add9, 9, maj9, m9, 11, 13, slash chords…), key, scale, tempo, time signature, progression with roman numerals |
| Playback / export | piano synth playback, MIDI export (pitch, start, duration, velocity, tempo, meter), MIDI import, rendered-piano WAV, recorded take audio, project save/open (+ autosave) |

Keyboard: `Space` play/pause · `R` record · `Esc` stop · `Home` rewind · `Del` delete · `Ctrl+Z / Ctrl+Shift+Z` undo/redo ·
wheel = scroll, `Shift`+wheel = horizontal, `Ctrl`+wheel = time zoom, `Alt`+wheel = pitch zoom.

## Architecture

```
getUserMedia (raw: no AGC/echo/NS)
   └─ AudioWorklet  public/capture-worklet.js   mono mix / L / R, 1024-sample hops, level meter
        └─ MessagePort (direct, never touches the main thread)
             └─ Web Worker  engine/transcriber.worker.ts
                  └─ TranscriptionEngine ── PitchDetector ── NoteTracker   (pure TS, no DOM)
                        └─ events: noteOn / noteUpdate / noteOff / frame
   AudioEngine (main thread facade, typed event emitter)
        └─ app/studio.ts (controller) ─► Zustand stores ─► React + canvas components
```

* `src/engine/` — `fft`, `PitchDetector`, `NoteTracker`, `TranscriptionEngine`, `AudioEngine`, worker + protocol. The engine has no DOM dependency, so it is unit-tested in Node on synthetic signals.
* `src/music/` — `ChordRecognizer`, `Analysis` (key, scale, tempo, meter, progression).
* `src/midi/` — `MidiExporter`, `MidiImporter` (own SMF writer/parser, round-trip tested).
* `src/playback/` — additive piano synth, look-ahead `Player`, `Metronome`, offline WAV render.
* `src/store/` — `project` (notes, history, quantise), `transport`, `live`, `view`, `audio`.
* `src/components/` — `PianoKeyboard`, `PianoRoll`, `VelocityLane`, `RecordingController`, `ChordDisplay`, `InputPanel`, `EditToolbar`, `AnalysisPanel`.

Notes are stored in **quarter-note beats** (like a DAW). The tempo field defines the grid/export tempo; `Fit grid` re-times the
project to a detected tempo while keeping notes at their real-time positions.

## The transcription engine

*Polyphonic pitch detection* (`PitchDetector`): Hann-windowed, zero-padded FFT → spectral peaks (parabolic interpolation on the
log-magnitude, local-contrast + absolute floor) → **iterative multi-F0 estimation**: every MIDI candidate scores the harmonic series it explains
(tolerant of inharmonicity); the best candidate is accepted and its partials are *subtracted under a causal spectral-smoothness model*, so
notes sharing partials (octaves, fifths, chord tones over a bass) survive while **harmonics are not reported as extra notes**. Ghost rejection
requires the fundamental peak, two of the first three partials and an odd partial; acceptance thresholds were fitted on randomised chords.

*Temporal tracking* (`NoteTracker`): N-frame onset hysteresis (kills flicker), lower evidence needed to *keep* a sounding note than to *create* one,
semitone-neighbour leakage guard, extra evidence for octave/12th candidates appearing with their fundamental, energy-based onset times (back-dating
the 186 ms window), per-note short-window energy probe for **re-strike detection** of repeated same-pitch notes, silence detection that closes
notes where the sound really ended, blips < 70 ms discarded.

Velocity is the peak partial energy in the first ~150 ms (dBFS → 1–127; trim in *Input ⚙*). *Analysis window* trades latency for accuracy: Fast 93 ms · Balanced 186 ms · Precise 372 ms.

### Why not Basic Pitch / ONNX?
Spotify Basic Pitch is a good polyphonic model but works on ~2 s chunks of 22.05 kHz audio with a CNN, giving ≥ several hundred ms of latency, a multi-MB
model download and a TF.js/ONNX runtime. For a *live* tool that must react in ~100–200 ms with low CPU, a DSP engine in a worker was the better first choice
(≈ 6 % of one core with dense chords). `PitchDetector.detect(frame, prior)` is the single seam: a model-based detector (Basic Pitch on ONNX Runtime Web, run
in the same worker) can be dropped in behind the same `Detection[]` interface — recommended next step for offline-file accuracy.

### Measured behaviour (synthetic piano-like signals with inharmonicity + noise, `npm test`)
* every single note C2–C7 detected with **no harmonic ghosts**; triads, 7ths, 4-voice voicings, bass+chord layers exact on isolated frames
* fast 8th-note melody @150 BPM: 13/13 notes, 0 spurious; arpeggios with re-struck pitches: 6/7; repeated same-note strikes separated 4/4
* random 1–5 note chords with 4× dynamic range: ~84 % note recall at ~98 % precision per frame
* harsh benchmark (random pieces, dull mic, noise; `src/engine/benchmark.test.ts`) note-level F1: **0.91 dry · 0.85 small room (RT60 0.4 s) · 0.79 live room (RT60 0.9 s)**
* end-to-end in headless Chromium with a fake microphone playing a chord/arpeggio WAV: Cmaj7 → Am → F → G7 → C arpeggio recognised live, 0 console errors

### Known limitations (honest list)
* An octave *doubling* (e.g. A2 + A3 together) or a note hidden under a loud, harmonically rich bass can be missed — partials coincide.
* Tight semitone clusters are not resolved; sub-C2 fundamentals rely on their partials (window resolution ≈ 5–10 Hz).
* Detection latency ≈ 100–200 ms (window + 2-frame hysteresis); notes are back-dated to their real onset.
* Real instruments, reverb and room noise will lower accuracy versus the synthetic tests — use *Sensitivity*, *Noise gate* and the window size.
* Tempo / time signature are heuristic estimates and are labelled with a confidence value.
* Not yet tuned on real piano recordings — the benchmark above is synthetic (real audio hosts were not reachable from the build sandbox). Treat the numbers as a regression guard, not a promise.

## Roadmap
1. Benchmark against real piano recordings; tune thresholds; optional Basic Pitch (ONNX) detector for offline files.
2. Sustain-pedal-aware offsets; pitch-bend/vibrato smoothing; per-instrument profiles.
3. Loop playback, SoundFont playback, multi-track, MIDI-out.
