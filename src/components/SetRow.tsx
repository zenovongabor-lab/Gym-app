import { useState } from 'react'
import { db, type Effort, type SetLog } from '../db'
import { hasWeight, weightUnit, type Exercise } from '../plan'
import { useStartRest } from './RestTimer'
import { HoldTimer } from './HoldTimer'

const EFFORTS: { key: Effort; label: string; hint: string; holdHint: string }[] = [
  { key: 'easy', label: 'Easy', hint: '4+ reps left', holdHint: 'could hold a lot longer' },
  { key: 'right', label: 'Right', hint: '2–3 reps left', holdHint: 'a little left' },
  { key: 'hard', label: 'Very hard', hint: '0–1 reps left', holdHint: 'nothing left' },
]

interface Props {
  ex: Exercise
  sessionId: number
  setIndex: number
  log?: SetLog
  prevLog?: SetLog // the set just above in this session, for "same as last set"
  suggestedWeight?: number
}

type Draft = {
  weight: string | null // null = untouched, show the suggestion
  assistance: string
  value: string
  left: string
  right: string
  split: boolean
  effort?: Effort
}

const str = (n?: number) => (n == null ? '' : String(n))
const num = (s: string) => {
  const n = parseFloat(s.replace(',', '.'))
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

function draftFrom(log?: SetLog): Draft {
  return {
    weight: log?.weightKg != null ? String(log.weightKg) : null,
    assistance: str(log?.assistanceKg),
    value: str(log?.value),
    left: str(log?.valueLeft),
    right: str(log?.valueRight),
    split: log?.valueLeft != null || log?.valueRight != null,
    effort: log?.effort,
  }
}

export function SetRow({ ex, sessionId, setIndex, log, prevLog, suggestedWeight }: Props) {
  const [draft, setDraft] = useState<Draft>(() => draftFrom(log))
  const [dirty, setDirty] = useState(false)
  const startRest = useStartRest()
  const update = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }))
    setDirty(true)
  }

  const unit = ex.timeBased ? 'seconds' : 'reps'
  const weightShown = draft.weight ?? str(suggestedWeight)
  const valueOk = draft.split ? num(draft.left) != null && num(draft.right) != null : num(draft.value) != null
  const weightOk = !hasWeight(ex) || num(weightShown) != null
  const canSave = valueOk && weightOk && (dirty || !log)

  function sameAsLast() {
    if (!prevLog) return
    setDraft(draftFrom(prevLog))
    setDirty(true)
  }

  async function save() {
    // Only a newly logged set starts the rest timer, not an edit.
    if (!log) startRest(ex)
    const record: Omit<SetLog, 'id'> = {
      sessionId,
      exerciseId: ex.id,
      setIndex,
      weightKg: hasWeight(ex) ? num(weightShown) : undefined,
      assistanceKg: ex.trackAssistanceKg ? num(draft.assistance) : undefined,
      value: draft.split ? undefined : num(draft.value),
      valueLeft: draft.split ? num(draft.left) : undefined,
      valueRight: draft.split ? num(draft.right) : undefined,
      effort: draft.effort,
      loggedAt: Date.now(),
    }
    if (log) await db.sets.put({ ...record, id: log.id })
    else await db.sets.add(record)
    setDirty(false)
  }

  return (
    <div className={`set-row${log && !dirty ? ' set-saved' : ''}`}>
      <div className="set-head">
        <span className="set-label">Set {setIndex + 1}</span>
        {prevLog && (
          <button className="btn btn-ghost btn-small" onClick={sameAsLast}>Same as last set</button>
        )}
      </div>

      <div className="set-fields">
        {hasWeight(ex) && (
          <label className="field">
            <span>{weightUnit(ex)}</span>
            <input
              inputMode="decimal"
              value={weightShown}
              onChange={(e) => update({ weight: e.target.value })}
            />
          </label>
        )}
        {ex.trackAssistanceKg && (
          <label className="field">
            <span>assist kg</span>
            <input
              inputMode="decimal"
              placeholder="0"
              value={draft.assistance}
              onChange={(e) => update({ assistance: e.target.value })}
            />
          </label>
        )}
        {draft.split ? (
          <>
            <label className="field">
              <span>left {unit}</span>
              <input inputMode="numeric" value={draft.left} onChange={(e) => update({ left: e.target.value })} />
            </label>
            <label className="field">
              <span>right {unit}</span>
              <input inputMode="numeric" value={draft.right} onChange={(e) => update({ right: e.target.value })} />
            </label>
          </>
        ) : (
          <label className="field">
            <span>{ex.perSide ? `${unit} each side` : unit}</span>
            <input inputMode="numeric" value={draft.value} onChange={(e) => update({ value: e.target.value })} />
          </label>
        )}
      </div>

      {ex.timeBased && (
        <div className="holds">
          {draft.split ? (
            <>
              <HoldTimer label="Time left side" min={ex.secMin!} max={ex.secMax!} onStop={(s) => update({ left: String(s) })} />
              <HoldTimer label="Time right side" min={ex.secMin!} max={ex.secMax!} onStop={(s) => update({ right: String(s) })} />
            </>
          ) : (
            <HoldTimer label="Time the hold" min={ex.secMin!} max={ex.secMax!} onStop={(s) => update({ value: String(s) })} />
          )}
        </div>
      )}

      {ex.perSide && (
        <label className="check-inline">
          <input type="checkbox" checked={draft.split} onChange={(e) => update({ split: e.target.checked })} />
          Log left and right separately
        </label>
      )}

      <div className="effort" role="group" aria-label="How hard did it feel?">
        {EFFORTS.map((e) => (
          <button
            key={e.key}
            className={`effort-btn effort-${e.key}${draft.effort === e.key ? ' active' : ''}`}
            aria-pressed={draft.effort === e.key}
            onClick={() => update({ effort: e.key })}
          >
            <strong>{e.label}</strong>
            <small>{ex.timeBased ? e.holdHint : e.hint}</small>
          </button>
        ))}
      </div>

      <button className="btn btn-primary btn-block" disabled={!canSave} onClick={save}>
        {log && !dirty ? 'Saved ✓' : log ? 'Update set' : 'Log set'}
      </button>
    </div>
  )
}
