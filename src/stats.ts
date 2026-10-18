import type { Session, SetLog } from './db'
import { hasWeight, type Exercise } from './plan'

/** Reps (or seconds) in one set. Per-side sets count both sides. */
export function setTotal(ex: Exercise, s: SetLog): number {
  if (s.valueLeft != null || s.valueRight != null) return (s.valueLeft ?? 0) + (s.valueRight ?? 0)
  return (s.value ?? 0) * (ex.perSide ? 2 : 1)
}

/** Best single value in a set (one side for per-side sets). */
export function setBest(s: SetLog): number {
  return Math.max(s.value ?? 0, s.valueLeft ?? 0, s.valueRight ?? 0)
}

export function valueUnit(ex: Exercise): string {
  return ex.timeBased ? 's' : 'reps'
}

/** "65 kg × 10 · Right", "L 30 s / R 28 s", "8 reps · assist 10 kg" */
export function describeSet(ex: Exercise, s: SetLog): string {
  const unit = valueUnit(ex)
  let amount: string
  if (s.valueLeft != null || s.valueRight != null) amount = `L ${s.valueLeft ?? '–'} / R ${s.valueRight ?? '–'} ${unit}`
  else amount = `${s.value ?? '–'} ${unit}${ex.perSide ? ' each side' : ''}`
  const parts = [s.weightKg != null ? `${s.weightKg} kg × ${amount.replace(/ reps$/, '')}` : amount]
  if (s.assistanceKg) parts.push(`assist ${s.assistanceKg} kg`)
  if (s.effort) parts.push({ easy: 'Easy', right: 'Right', hard: 'Very hard' }[s.effort])
  return parts.join(' · ')
}

export interface SessionPoint {
  session: Session
  sets: SetLog[]
  topWeight?: number
  total: number
}

/** One point per session that has sets for this exercise, oldest first. */
export function seriesFor(ex: Exercise, sets: SetLog[], sessions: Map<number, Session>): SessionPoint[] {
  const bySession = new Map<number, SetLog[]>()
  for (const s of sets) {
    if (s.exerciseId !== ex.id) continue
    const list = bySession.get(s.sessionId) ?? []
    list.push(s)
    bySession.set(s.sessionId, list)
  }
  const points: SessionPoint[] = []
  for (const [id, list] of bySession) {
    const session = sessions.get(id)
    if (!session) continue
    list.sort((a, b) => a.setIndex - b.setIndex)
    const weights = list.map((s) => s.weightKg).filter((w): w is number => w != null)
    points.push({
      session,
      sets: list,
      topWeight: hasWeight(ex) && weights.length ? Math.max(...weights) : undefined,
      total: list.reduce((n, s) => n + setTotal(ex, s), 0),
    })
  }
  return points.sort((a, b) => a.session.startedAt - b.session.startedAt)
}

export interface PersonalBest {
  text: string
  date: number
}

/** Heaviest set for weighted exercises; otherwise the most reps or the longest hold in one set. */
export function personalBest(ex: Exercise, points: SessionPoint[]): PersonalBest | undefined {
  let best: { set: SetLog; date: number } | undefined
  const better = (a: SetLog, b: SetLog) =>
    hasWeight(ex)
      ? (a.weightKg ?? 0) - (b.weightKg ?? 0) || setBest(a) - setBest(b)
      : setBest(a) - setBest(b) || (b.assistanceKg ?? 0) - (a.assistanceKg ?? 0)
  for (const p of points) {
    for (const s of p.sets) {
      if (!best || better(s, best.set) > 0) best = { set: s, date: p.session.startedAt }
    }
  }
  if (!best) return undefined
  const s = best.set
  const unit = valueUnit(ex)
  const side = ex.perSide ? (unit === 's' ? ' (one side)' : ' each side') : ''
  let text = hasWeight(ex) ? `${s.weightKg} kg × ${setBest(s)}${side}` : `${setBest(s)} ${unit}${side}`
  if (s.assistanceKg) text += ` · assist ${s.assistanceKg} kg`
  return { text, date: best.date }
}
