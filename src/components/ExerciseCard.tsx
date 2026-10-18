import { useLiveQuery } from 'dexie-react-hooks'
import { db, lastSetBefore, type SetLog } from '../db'
import { targetText, testWeightText, type Exercise } from '../plan'
import { PosePair } from './PosePair'
import { SetRow } from './SetRow'
import { PainFlagBox } from './PainFlagBox'

export function ExerciseCard({ ex, sessionId }: { ex: Exercise; sessionId: number }) {
  const logs = useLiveQuery(
    () => db.sets.where({ sessionId, exerciseId: ex.id }).sortBy('setIndex'),
    [sessionId, ex.id],
  )
  // undefined while loading, null when there is no earlier session
  const lastTime = useLiveQuery(async () => (await lastSetBefore(ex.id, sessionId)) ?? null, [ex.id, sessionId])
  if (!logs || lastTime === undefined) return null

  const byIndex = new Map(logs.map((l) => [l.setIndex, l]))
  const testWeight = testWeightText(ex)
  const count = ex.sets ?? 1

  return (
    <article className="card exercise">
      <h3>{ex.name}</h3>
      <PosePair image={ex.image} name={ex.name} />
      <p className="cue">{ex.cue}</p>
      <dl className="facts">
        <div><dt>Target</dt><dd>{targetText(ex)}</dd></div>
        {testWeight && <div><dt>Test weight</dt><dd>{testWeight}</dd></div>}
        {lastTime?.weightKg != null && <div><dt>Last time</dt><dd>{lastTime.weightKg} kg</dd></div>}
        {ex.currentMaxCleanReps && <div><dt>Current max</dt><dd>{ex.currentMaxCleanReps} clean reps</dd></div>}
      </dl>

      {Array.from({ length: count }, (_, i) => {
        const log = byIndex.get(i)
        // Previous set in this session, or else the last weight used, or else the plan's lower test weight.
        let prev: SetLog | undefined
        for (let j = i - 1; j >= 0 && !prev; j--) prev = byIndex.get(j)
        const suggested = prev?.weightKg ?? lastTime?.weightKg ?? ex.testWeightKg?.[0]
        return (
          <SetRow
            key={`${i}-${log?.id ?? 'new'}`}
            ex={ex}
            sessionId={sessionId}
            setIndex={i}
            log={log}
            prevLog={prev}
            suggestedWeight={suggested}
          />
        )
      })}

      <PainFlagBox sessionId={sessionId} exerciseId={ex.id} />
    </article>
  )
}
