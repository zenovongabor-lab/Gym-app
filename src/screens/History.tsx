import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { WORKOUT_COLORS, formatDate, workoutLabel } from '../plan'

export function History() {
  const data = useLiveQuery(async () => {
    const [sessions, sets, checks] = await Promise.all([db.sessions.toArray(), db.sets.toArray(), db.checks.toArray()])
    const counts = new Map<number, number>()
    for (const s of sets) counts.set(s.sessionId, (counts.get(s.sessionId) ?? 0) + 1)
    for (const c of checks) if (c.done) counts.set(c.sessionId, (counts.get(c.sessionId) ?? 0) + 1)
    return { sessions: sessions.sort((a, b) => b.startedAt - a.startedAt), counts }
  })
  if (!data) return null

  return (
    <main className="screen">
      <header className="screen-head">
        <h1>History</h1>
      </header>
      {data.sessions.length === 0 ? (
        <p className="muted">No sessions yet. Your logged workouts will show up here.</p>
      ) : (
        <ul className="history-list">
          {data.sessions.map((s) => {
            const n = data.counts.get(s.id) ?? 0
            const what = s.workout === 'RECOVERY' ? `${n} done` : `${n} set${n === 1 ? '' : 's'}`
            return (
              <li key={s.id}>
                <a href={`#/history/${s.id}`} style={{ '--accent': WORKOUT_COLORS[s.workout] } as React.CSSProperties}>
                  <span className="badge">{workoutLabel(s.workout)}</span>
                  <span className="history-main">
                    <strong>{formatDate(s.startedAt, true)}</strong>
                    <span className="muted">
                      {what}{s.finishedAt ? '' : ' · not finished'}{s.note ? ` · “${s.note}”` : ''}
                    </span>
                  </span>
                  <span aria-hidden="true" className="muted">›</span>
                </a>
              </li>
            )
          })}
        </ul>
      )}
    </main>
  )
}
