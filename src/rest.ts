import type { Exercise } from './plan'

// The plan: about 120 s after demanding compound lifts, 60–120 s after smaller ones.
const COMPOUND = new Set([
  'chest_press_a', 'lat_pulldown', 'goblet_squat',
  'seated_row', 'incline_db_press', 'romanian_deadlift',
  'leg_press', 'pull_up', 'chest_press_c', 'shoulder_press',
])

export const MIN_REST_SEC = 15
export const MAX_REST_SEC = 300

export function defaultRestSec(ex: Exercise): number {
  if (COMPOUND.has(ex.id)) return 120
  if (ex.timeBased) return 60
  return 90
}

export function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
