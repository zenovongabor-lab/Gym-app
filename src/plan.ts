import raw from '../data/plan.json'

export type WorkoutKey = 'A' | 'B' | 'C' | 'RECOVERY'

export interface Exercise {
  id: string
  name: string
  image: string
  cue: string
  sets?: number
  repMin?: number
  repMax?: number
  secMin?: number
  secMax?: number
  equipment?: 'machine' | 'dumbbell' | 'bodyweight'
  perHand?: boolean
  perSide?: boolean
  timeBased?: boolean
  totalForBothDumbbells?: boolean
  testWeightKg?: number[]
  testWeightText?: string
  trackAssistanceKg?: boolean
  currentMaxCleanReps?: string
  // Recovery-only fields
  rounds?: string
  duration?: string
  durationSec?: number | number[]
  durationMin?: number[]
}

export interface Workout {
  title: string
  intro: string
  note?: string | null
  exercises: Exercise[]
}

export interface Plan {
  version: number
  schedule: { day: string; workout: WorkoutKey }[]
  workouts: Record<WorkoutKey, Workout>
}

// data/plan.json is the source of truth; nothing here changes its numbers.
export const plan = raw as unknown as Plan

export const WORKOUT_KEYS: WorkoutKey[] = ['A', 'B', 'C', 'RECOVERY']

export const WORKOUT_COLORS: Record<WorkoutKey, string> = {
  A: '#D7382D',
  B: '#2563C9',
  C: '#1F9D6B',
  RECOVERY: '#0E8F9A',
}

export function workoutLabel(key: WorkoutKey): string {
  return key === 'RECOVERY' ? 'Recovery' : `Workout ${key}`
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function workoutForDate(date: Date): WorkoutKey {
  const day = WEEKDAYS[date.getDay()]
  return plan.schedule.find((s) => s.day === day)?.workout ?? 'RECOVERY'
}

/** Local calendar date as YYYY-MM-DD. */
export function dateKey(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${m}-${d}`
}

function range(a: number, b: number, unit = ''): string {
  return a === b ? `${a}${unit}` : `${a}–${b}${unit}`
}

/** "3 × 8–12", "2 × 20–40 s per side", or the recovery dose. */
export function targetText(ex: Exercise): string {
  const side = ex.perSide ? ' per side' : ''
  if (ex.timeBased && ex.sets) return `${ex.sets} × ${range(ex.secMin!, ex.secMax!, ' s')}${side}`
  if (ex.sets) return `${ex.sets} × ${range(ex.repMin!, ex.repMax!)}${side}`

  const rounds = ex.rounds ? `${ex.rounds} round${ex.rounds === '1' ? '' : 's'}` : ''
  let dose = ex.duration ?? ''
  if (ex.durationSec != null) {
    const [a, b] = Array.isArray(ex.durationSec) ? ex.durationSec : [ex.durationSec, ex.durationSec]
    dose = range(a, b, ' s')
  }
  if (ex.durationMin) dose = range(ex.durationMin[0], ex.durationMin[1], ' min')
  return [rounds, dose + side].filter(Boolean).join(' · ')
}

export function hasWeight(ex: Exercise): boolean {
  return ex.testWeightKg != null
}

/** Short unit label for the weight input. */
export function weightUnit(ex: Exercise): string {
  if (ex.perHand) return 'kg / hand'
  if (ex.totalForBothDumbbells) return 'kg total'
  return 'kg'
}

/** The plan's suggested test weight in plain words. */
export function testWeightText(ex: Exercise): string | null {
  if (ex.testWeightText) return ex.testWeightText
  if (!ex.testWeightKg) return null
  const [a, b] = ex.testWeightKg
  let suffix = ''
  if (ex.perHand) suffix = ' per hand'
  else if (ex.totalForBothDumbbells) suffix = ' total (both dumbbells together)'
  else if (ex.equipment === 'dumbbell') suffix = ' (one dumbbell)'
  return `${range(a, b, ' kg')}${suffix}`
}

export interface ExerciseRef {
  ex: Exercise
  workout: WorkoutKey
}

/** Every exercise by id, with the workout it belongs to. */
export const exercisesById: Map<string, ExerciseRef> = new Map(
  WORKOUT_KEYS.flatMap((w) => plan.workouts[w].exercises.map((ex) => [ex.id, { ex, workout: w }] as const)),
)

export function formatDate(d: Date | number, long = false): string {
  return new Date(d).toLocaleDateString(
    undefined,
    long ? { weekday: 'long', day: 'numeric', month: 'long' } : { day: 'numeric', month: 'short' },
  )
}
