import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { WORKOUT_COLORS, plan, workoutLabel } from '../plan'
import { ExerciseCard } from '../components/ExerciseCard'
import { RecoveryItem } from '../components/RecoveryItem'

export function SessionScreen({ sessionId }: { sessionId: number }) {
  const session = useLiveQuery(async () => (await db.sessions.get(sessionId)) ?? null, [sessionId])
  if (session === undefined) return null
  if (session === null) {
    return (
      <main className="screen">
        <p>That session wasn't found.</p>
        <a className="btn" href="#/today">Back to Today</a>
      </main>
    )
  }

  const workout = plan.workouts[session.workout]
  const isRecovery = session.workout === 'RECOVERY'

  async function finish() {
    await db.sessions.update(sessionId, { finishedAt: Date.now() })
    location.hash = '#/today'
  }

  return (
    <main className="screen" style={{ '--accent': WORKOUT_COLORS[session.workout] } as React.CSSProperties}>
      <header className="screen-head">
        <a className="back" href="#/today">← Today</a>
        <span className="badge">{workoutLabel(session.workout)}</span>
        <h1>{workout.title}</h1>
        <p className="muted">
          {new Date(session.startedAt).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
        </p>
        <p>{workout.intro}</p>
        {workout.note && <p className="note-box">{workout.note}</p>}
      </header>

      {workout.exercises.map((ex) =>
        isRecovery
          ? <RecoveryItem key={ex.id} ex={ex} sessionId={sessionId} />
          : <ExerciseCard key={ex.id} ex={ex} sessionId={sessionId} />,
      )}

      <section className="card">
        <label className="field">
          <span>Session notes</span>
          <textarea
            rows={2}
            placeholder={'e.g. "felt tired", "new gym"'}
            defaultValue={session.note ?? ''}
            onBlur={(e) => db.sessions.update(sessionId, { note: e.target.value.trim() || undefined })}
          />
        </label>
      </section>

      {session.finishedAt ? (
        <p className="done-note center">Finished. Good work.</p>
      ) : (
        <button className="btn btn-primary btn-block btn-big" onClick={finish}>Finish session</button>
      )}
    </main>
  )
}
