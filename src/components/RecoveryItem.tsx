import { useLiveQuery } from 'dexie-react-hooks'
import { db, type CheckLog } from '../db'
import { targetText, type Exercise } from '../plan'
import { PosePair } from './PosePair'
import { PainFlagBox } from './PainFlagBox'

export function RecoveryItem({ ex, sessionId }: { ex: Exercise; sessionId: number }) {
  const check = useLiveQuery(
    async () => (await db.checks.where({ sessionId, exerciseId: ex.id }).first()) ?? null,
    [sessionId, ex.id],
  )
  if (check === undefined) return null

  async function save(patch: Partial<CheckLog>) {
    if (check) await db.checks.update(check.id, patch)
    else await db.checks.add({ sessionId, exerciseId: ex.id, done: false, ...patch })
  }

  return (
    <article className={`card exercise${check?.done ? ' done' : ''}`}>
      <label className="check-title">
        <input type="checkbox" checked={check?.done ?? false} onChange={(e) => save({ done: e.target.checked })} />
        <h3>{ex.name}</h3>
      </label>
      <PosePair image={ex.image} name={ex.name} />
      <p className="cue">{ex.cue}</p>
      <dl className="facts">
        <div><dt>Dose</dt><dd>{targetText(ex)}</dd></div>
      </dl>
      {ex.durationMin && (
        <label className="field field-inline">
          <span>Minutes walked</span>
          <input
            inputMode="numeric"
            defaultValue={check?.minutes ?? ''}
            onBlur={(e) => {
              const n = parseInt(e.target.value, 10)
              save({ minutes: Number.isFinite(n) ? n : undefined })
            }}
          />
        </label>
      )}
      <textarea
        className="note"
        rows={1}
        placeholder="Notes (optional)"
        defaultValue={check?.note ?? ''}
        onBlur={(e) => save({ note: e.target.value.trim() || undefined })}
      />
      <PainFlagBox sessionId={sessionId} exerciseId={ex.id} />
    </article>
  )
}
