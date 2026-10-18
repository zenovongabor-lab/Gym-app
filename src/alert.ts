// Short beep + vibration, generated locally (no audio files, no network).

let ctx: AudioContext | undefined

/** Call from a tap handler so the browser allows sound later on. */
export function unlockAudio() {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
  } catch {
    // Sound is a nice-to-have; the visual timer still works.
  }
}

export function alertUser(beeps = 2) {
  navigator.vibrate?.(Array.from({ length: beeps * 2 - 1 }, (_, i) => (i % 2 ? 120 : 200)))
  if (!ctx) return
  const t0 = ctx.currentTime
  for (let i = 0; i < beeps; i++) {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.frequency.value = 880
    const start = t0 + i * 0.3
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(0.3, start + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.2)
    osc.connect(gain).connect(ctx.destination)
    osc.start(start)
    osc.stop(start + 0.22)
  }
}
