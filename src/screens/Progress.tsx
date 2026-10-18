import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { WORKOUT_COLORS, WORKOUT_KEYS, formatDate, plan, weightUnit, workoutLabel } from '../plan'
import { describeSet, personalBest, seriesFor, valueUnit } from '../stats'
import { LineChart } from '../components/LineChart'

const TRAINING = WORKOUT_KEYS.filter((k) => k !== 'RECOVERY')

export function Progress() {
  const data = useLiveQuery(async () => {
    const [sessions, sets] = await Promise.all([db.sessions.toArray(), db.sets.toArray()])
    const byId = new Map(sessions.map((s) => [s.id, s]))
    const series = new Map(
      TRAINING.flatMap((w) => plan.workouts[w].exercises).map((ex) => [ex.id, seriesFor(ex, sets, byId)]),
    )
    // Default to the exercise logged most recently.
    const latest = sets.reduce<(typeof sets)[number] | undefined>((a, s) => (!a || s.loggedAt > a.loggedAt ? s : a), undefined)
    return { series, latestId: latest?.exerciseId }
  })
  const [picked, setPicked] = useState<string>()
  const [showTable, setShowTable] = useState(false)
  if (!data) return null

  const logged = TRAINING.flatMap((w) =>
    plan.workouts[w].exercises.filter((ex) => data.series.get(ex.id)!.length > 0).map((ex) => ({ ex, w })),
  )
  if (logged.length === 0) {
    return (
      <main className="screen">
        <header className="screen-head"><h1>Progress</h1></header>
        <p className="muted">Log a workout and your charts and personal bests will show up here.</p>
      </main>
    )
  }

  const current = logged.find((l) => l.ex.id === (picked ?? data.latestId)) ?? logged[0]
  const { ex, w } = current
  const points = data.series.get(ex.id)!
  const unit = valueUnit(ex)
  const totalLabel = `${unit === 's' ? 'Total seconds' : 'Total reps'} per session${ex.perSide ? ' (both sides)' : ''}`
  const weightPoints = points.filter((p) => p.topWeight != null).map((p) => ({ t: p.session.startedAt, v: p.topWeight! }))

  return (
    <main className="screen" style={{ '--accent': WORKOUT_COLORS[w] } as React.CSSProperties}>
      <header className="screen-head">
        <h1>Progress</h1>
      </header>

      <label className="field">
        <span>Exercise</span>
        <select value={ex.id} onChange={(e) => setPicked(e.target.value)}>
          {TRAINING.map((k) => {
            const items = logged.filter((l) => l.w === k)
            return items.length ? (
              <optgroup key={k} label={workoutLabel(k)}>
                {items.map((l) => <option key={l.ex.id} value={l.ex.id}>{l.ex.name}</option>)}
              </optgroup>
            ) : null
          })}
        </select>
      </label>

      <section className={`card chart-card series-${w}`}>
        {weightPoints.length > 0 && (
          <LineChart title={`Top weight (${weightUnit(ex)})`} unit={weightUnit(ex)} points={weightPoints} />
        )}
        <LineChart title={totalLabel} unit={unit} points={points.map((p) => ({ t: p.session.startedAt, v: p.total }))} />
        <button className="btn btn-ghost btn-small" onClick={() => setShowTable((v) => !v)} aria-expanded={showTable}>
          {showTable ? 'Hide table' : 'Show as table'}
        </button>
        {showTable && (
          <table className="data-table">
            <thead>
              <tr><th>Date</th><th>Sets</th></tr>
            </thead>
            <tbody>
              {[...points].reverse().map((p) => (
                <tr key={p.session.id}>
                  <td><a href={`#/history/${p.session.id}`}>{formatDate(p.session.startedAt)}</a></td>
                  <td>{p.sets.map((s) => <div key={s.id}>{describeSet(ex, s)}</div>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section>
        <h2>Personal bests</h2>
        <ul className="pb-list">
          {logged.map(({ ex: e, w: k }) => {
            const pb = personalBest(e, data.series.get(e.id)!)
            return pb ? (
              <li key={e.id}>
                <span className="pb-key" style={{ background: WORKOUT_COLORS[k] }} aria-hidden="true" />
                <span className="pb-name">{e.name} <span className="muted">· {k}</span></span>
                <span className="pb-value">
                  <strong>{pb.text}</strong>
                  <span className="muted">{formatDate(pb.date)}</span>
                </span>
              </li>
            ) : null
          })}
        </ul>
      </section>
    </main>
  )
}
