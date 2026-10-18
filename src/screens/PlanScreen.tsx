import { useState } from 'react'
import { WORKOUT_COLORS, WORKOUT_KEYS, plan, targetText, testWeightText, workoutLabel, type WorkoutKey } from '../plan'
import { PosePair } from '../components/PosePair'
import { SafetyNotes } from '../components/SafetyNotes'

export function PlanScreen() {
  const [key, setKey] = useState<WorkoutKey>('A')
  const workout = plan.workouts[key]

  return (
    <main className="screen" style={{ '--accent': WORKOUT_COLORS[key] } as React.CSSProperties}>
      <header className="screen-head">
        <h1>Plan</h1>
        <ul className="schedule">
          {plan.schedule.map((s) => (
            <li key={s.day}>
              <span>{s.day}</span>
              <span className="badge" style={{ '--accent': WORKOUT_COLORS[s.workout] } as React.CSSProperties}>
                {workoutLabel(s.workout)}
              </span>
            </li>
          ))}
        </ul>
      </header>

      <div className="tabs sticky-tabs">
        {WORKOUT_KEYS.map((k) => (
          <button
            key={k}
            className={`tab${k === key ? ' active' : ''}`}
            style={{ '--accent': WORKOUT_COLORS[k] } as React.CSSProperties}
            onClick={() => setKey(k)}
          >
            {k === 'RECOVERY' ? 'Recovery' : k}
          </button>
        ))}
      </div>

      <section className="workout-intro">
        <h2>{workout.title}</h2>
        <p>{workout.intro}</p>
        {workout.note && <p className="note-box">{workout.note}</p>}
      </section>

      {workout.exercises.map((ex) => {
        const tw = testWeightText(ex)
        return (
          <article key={ex.id} className="card exercise">
            <h3>{ex.name}</h3>
            <PosePair image={ex.image} name={ex.name} />
            <p className="cue">{ex.cue}</p>
            <dl className="facts">
              <div><dt>{key === 'RECOVERY' ? 'Dose' : 'Target'}</dt><dd>{targetText(ex)}</dd></div>
              {tw && <div><dt>Test weight</dt><dd>{tw}</dd></div>}
            </dl>
          </article>
        )
      })}

      <SafetyNotes />
    </main>
  )
}
