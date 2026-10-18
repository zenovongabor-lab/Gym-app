import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { db } from '../db'
import { alertUser, unlockAudio } from '../alert'
import { MAX_REST_SEC, MIN_REST_SEC, defaultRestSec, formatClock } from '../rest'
import type { Exercise } from '../plan'

interface Rest {
  exerciseId: string
  name: string
  startedAt: number
  duration: number // seconds
}

const RestContext = createContext<(ex: Exercise) => void>(() => {})

/** Start the rest timer for an exercise (call from a tap handler). */
export const useStartRest = () => useContext(RestContext)

const prefKey = (exerciseId: string) => `rest:${exerciseId}`

export function RestTimerProvider({ children }: { children: ReactNode }) {
  const [rest, setRest] = useState<Rest | null>(null)
  const [now, setNow] = useState(Date.now)
  const [finished, setFinished] = useState(false)

  const start = useCallback((ex: Exercise) => {
    unlockAudio()
    const startedAt = Date.now()
    setFinished(false)
    setNow(startedAt)
    setRest({ exerciseId: ex.id, name: ex.name, startedAt, duration: defaultRestSec(ex) })
    // Use the length the user chose last time for this exercise, if any.
    void db.prefs.get(prefKey(ex.id)).then((p) => {
      if (p) setRest((r) => (r && r.startedAt === startedAt ? { ...r, duration: p.value } : r))
    })
  }, [])

  const remaining = rest ? rest.duration - (now - rest.startedAt) / 1000 : 0

  // Tick while running. Time is measured from timestamps, so it stays right
  // even if the phone throttles the page in the background.
  useEffect(() => {
    if (!rest || finished) return
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [rest, finished])

  useEffect(() => {
    if (rest && !finished && remaining <= 0) {
      setFinished(true)
      alertUser(3)
    }
  }, [rest, finished, remaining])

  // Hide the "rest done" banner after a little while.
  useEffect(() => {
    if (!finished) return
    const id = setTimeout(() => setRest(null), 10_000)
    return () => clearTimeout(id)
  }, [finished])

  function adjust(delta: number) {
    if (!rest) return
    const duration = Math.min(MAX_REST_SEC, Math.max(MIN_REST_SEC, rest.duration + delta))
    setRest({ ...rest, duration })
    void db.prefs.put({ key: prefKey(rest.exerciseId), value: duration })
  }

  return (
    <RestContext.Provider value={start}>
      {children}
      {rest && (
        <div className={`rest-bar${finished ? ' rest-done' : ''}`} role="timer" aria-live="polite">
          {finished ? (
            <>
              <div className="rest-text">
                <strong>Rest done</strong>
                <span>Ready for the next set.</span>
              </div>
              <button className="btn btn-small" onClick={() => setRest(null)}>OK</button>
            </>
          ) : (
            <>
              <button className="btn btn-small rest-adj" onClick={() => adjust(-15)} aria-label="15 seconds less">−15</button>
              <div className="rest-text">
                <strong className="rest-clock">{formatClock(remaining)}</strong>
                <span>Rest · {rest.name} · {formatClock(rest.duration)}</span>
              </div>
              <button className="btn btn-small rest-adj" onClick={() => adjust(15)} aria-label="15 seconds more">+15</button>
              <button className="btn btn-small" onClick={() => setRest(null)}>Skip</button>
            </>
          )}
          {!finished && (
            <div className="rest-progress" style={{ width: `${(remaining / rest.duration) * 100}%` }} />
          )}
        </div>
      )}
    </RestContext.Provider>
  )
}
