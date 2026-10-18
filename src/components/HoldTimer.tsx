import { useEffect, useRef, useState } from 'react'
import { alertUser, unlockAudio } from '../alert'

interface Props {
  label: string
  min: number
  max: number
  onStop: (seconds: number) => void
}

/** Count-up timer for holds. Beeps once at the bottom of the range and twice at the top. */
export function HoldTimer({ label, min, max, onStop }: Props) {
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now)
  const beeped = useRef({ min: false, max: false })

  const elapsed = startedAt ? (now - startedAt) / 1000 : 0

  useEffect(() => {
    if (!startedAt) return
    const id = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(id)
  }, [startedAt])

  useEffect(() => {
    if (!startedAt) return
    if (elapsed >= min && !beeped.current.min) {
      beeped.current.min = true
      alertUser(1)
    }
    if (elapsed >= max && !beeped.current.max) {
      beeped.current.max = true
      alertUser(2)
    }
  }, [startedAt, elapsed, min, max])

  function start() {
    unlockAudio()
    beeped.current = { min: false, max: false }
    const t = Date.now()
    setNow(t)
    setStartedAt(t)
  }

  function stop() {
    onStop(Math.floor(elapsed))
    setStartedAt(null)
  }

  const zone = elapsed >= max ? 'over' : elapsed >= min ? 'in' : 'under'

  return startedAt ? (
    <div className={`hold hold-${zone}`}>
      <span className="hold-clock">{Math.floor(elapsed)} s</span>
      <span className="hold-hint">
        {zone === 'under' ? `aim for ${min}–${max} s` : zone === 'in' ? 'in range: stop when form slips' : 'top of range: you can stop'}
      </span>
      <button className="btn btn-primary" onClick={stop}>Stop</button>
    </div>
  ) : (
    <button className="btn btn-ghost btn-small" onClick={start}>▶ {label}</button>
  )
}
