import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, startSession } from '../db'
import {
  WORKOUT_COLORS, WORKOUT_KEYS, dateKey, plan, targetText, workoutForDate, workoutLabel, type WorkoutKey,
} from '../plan'
import { PosePair } from '../components/PosePair'
import { SafetyNotes } from '../components/SafetyNotes'

export function Today() {
  const now = new Date()
  const today = dateKey(now)
  const scheduled = workoutForDate(now)
  const [chosen, setChosen] = useState<WorkoutKey>(scheduled)
  const workout = plan.workouts[chosen]
  const sessions = useLiveQuery(() => db.sessions.where('date').equals(today).toArray(), [today])
  const existing = sessions?.filter((s) => s.workout === chosen).at(-1)

  async function start() {
    const id = existing && !existing.finishedAt ? existing.id : await startSession(chosen, today)
    location.hash = `#/session/${id}`
  }

  return (
    <main className="screen">
      <header className="screen-head">
        <p className="eyebrow">
          {now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
        </p>
        <h1>{scheduled === 'RECOVERY' ? 'Recovery day' : `Today: ${workoutLabel(scheduled)}`}</h1>
      </header>

      <section className="card hero" style={{ '--accent': WORKOUT_COLORS[chosen] } as React.CSSProperties}>
        <span className="badge">{workoutLabel(chosen)}</span>
        <h2>{workout.title}</h2>
        <p>{workout.intro}</p>
        {existing?.finishedAt ? (
          <>
            <p className="done-note">Logged today. Nice work.</p>
            <a className="btn btn-block" href={`#/session/${existing.id}`}>View today's log</a>
          </>
        ) : (
          <button className="btn btn-primary btn-block btn-big" onClick={start}>
            {existing ? 'Resume' : chosen === 'RECOVERY' ? 'Start recovery' : 'Start workout'}
          </button>
        )}
      </section>

      <section className="switcher">
        <p className="muted">Doing a different session today?</p>
        <div className="tabs">
          {WORKOUT_KEYS.map((k) => (
            <button
              key={k}
              className={`tab${k === chosen ? ' active' : ''}`}
              style={{ '--accent': WORKOUT_COLORS[k] } as React.CSSProperties}
              onClick={() => setChosen(k)}
            >
              {k === 'RECOVERY' ? 'Recovery' : k}
            </button>
          ))}
        </div>
      </section>

      <ul className="ex-list">
        {workout.exercises.map((ex) => (
          <li key={ex.id} className="ex-list-item">
            <PosePair image={ex.image} name={ex.name} small />
            <div>
              <strong>{ex.name}</strong>
              <span className="muted">{targetText(ex)}</span>
            </div>
          </li>
        ))}
      </ul>

      <SafetyNotes />
    </main>
  )
}
