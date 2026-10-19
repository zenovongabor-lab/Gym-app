import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { WORKOUT_COLORS, formatDate, plan, workoutLabel } from '../plan'
import { describeSet } from '../stats'

export function HistoryDetail({ sessionId }: { sessionId: number }) {
  const [confirming, setConfirming] = useState(false)
  const data = useLiveQuery(async () => {
    const session = await db.sessions.get(sessionId)
    if (!session) return null
    const [sets, checks, flags] = await Promise.all([
      db.sets.where('sessionId').equals(sessionId).toArray(),
      db.checks.where('sessionId').equals(sessionId).toArray(),
      db.flags.where('sessionId').equals(sessionId).toArray(),
    ])
    return { session, sets, checks, flags }
  }, [sessionId])
  if (data === undefined) return null
  if (data === null) {
    return (
      <main className="screen">
        <p>That session wasn't found.</p>
        <a className="btn" href="#/history">Back to History</a>
      </main>
    )
  }

  const { session, sets, checks, flags } = data
  const workout = plan.workouts[session.workout]

  async function remove() {
    await db.transaction('rw', [db.sessions, db.sets, db.checks, db.flags], async () => {
      await db.sets.where('sessionId').equals(sessionId).delete()
      await db.checks.where('sessionId').equals(sessionId).delete()
      await db.flags.where('sessionId').equals(sessionId).delete()
      await db.sessions.delete(sessionId)
    })
    location.hash = '#/history'
  }

  return (
    <main className="screen" style={{ '--accent': WORKOUT_COLORS[session.workout] } as React.CSSProperties}>
      <header className="screen-head">
        <a className="back" href="#/history">← History</a>
        <span className="badge">{workoutLabel(session.workout)}</span>
        <h1>{formatDate(session.startedAt, true)}</h1>
        <p className="muted">{workout.title}{session.finishedAt ? '' : ' · not finished'}</p>
        {session.note && <p className="note-box">{session.note}</p>}
      </header>

      {workout.exercises.map((ex) => {
        const exSets = sets.filter((s) => s.exerciseId === ex.id).sort((a, b) => a.setIndex - b.setIndex)
        const check = checks.find((c) => c.exerciseId === ex.id)
        const exFlags = flags.filter((f) => f.exerciseId === ex.id)
        const skipped = session.workout === 'RECOVERY' ? !check?.done : exSets.length === 0
        return (
          <section key={ex.id} className={`card history-ex${skipped ? ' skipped' : ''}`}>
            <h3>{ex.name}</h3>
            {session.workout === 'RECOVERY' ? (
              <p>
                {check?.done ? '✓ Done' : 'Not done'}
                {check?.minutes != null && ` · ${check.minutes} min`}
                {check?.note && ` · ${check.note}`}
              </p>
            ) : exSets.length ? (
              <ol className="set-list">
                {exSets.map((s) => <li key={s.id}>{describeSet(ex, s)}</li>)}
              </ol>
            ) : (
              <p className="muted">Not logged</p>
            )}
            {exFlags.map((f) => (
              <p key={f.id} className="pain-note">⚠️ {f.note || 'Pain / dizziness flagged'}</p>
            ))}
          </section>
        )
      })}

      {confirming ? (
        <div className="card confirm-box" role="alertdialog" aria-label="Delete this session?">
          <p><strong>Delete this session and all its sets?</strong> This can't be undone.</p>
          <div className="row-buttons">
            <button className="btn" onClick={() => setConfirming(false)}>Keep it</button>
            <button className="btn btn-warn" onClick={remove}>Delete</button>
          </div>
        </div>
      ) : (
        <div className="row-buttons spread">
          <button className="btn btn-ghost btn-danger" onClick={() => setConfirming(true)}>Delete session</button>
          <a className="btn" href={`#/session/${session.id}`}>Edit sets</a>
        </div>
      )}
    </main>
  )
}
