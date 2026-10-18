import Dexie, { type EntityTable } from 'dexie'
import type { WorkoutKey } from './plan'

// Everything is stored in IndexedDB on this device only. No network calls.

export type Effort = 'easy' | 'right' | 'hard'

export interface Session {
  id: number
  workout: WorkoutKey
  date: string // YYYY-MM-DD, local
  startedAt: number
  finishedAt?: number
  note?: string
}

export interface SetLog {
  id: number
  sessionId: number
  exerciseId: string
  setIndex: number
  weightKg?: number
  assistanceKg?: number
  // Reps, or seconds for time-based exercises. Per-side exercises use
  // `value` for "both sides" or valueLeft/valueRight when logged separately.
  value?: number
  valueLeft?: number
  valueRight?: number
  effort?: Effort
  loggedAt: number
}

export interface CheckLog {
  id: number
  sessionId: number
  exerciseId: string
  done: boolean
  minutes?: number
  note?: string
}

export interface PainFlag {
  id: number
  sessionId: number
  exerciseId: string
  note: string
  createdAt: number
}

export interface Pref {
  key: string // e.g. "rest:<exerciseId>"
  value: number
}

class TrainingDB extends Dexie {
  sessions!: EntityTable<Session, 'id'>
  sets!: EntityTable<SetLog, 'id'>
  checks!: EntityTable<CheckLog, 'id'>
  flags!: EntityTable<PainFlag, 'id'>
  prefs!: EntityTable<Pref, 'key'>

  constructor() {
    super('training-app')
    this.version(1).stores({
      sessions: '++id, date, workout, startedAt',
      sets: '++id, sessionId, exerciseId, [sessionId+exerciseId]',
      checks: '++id, sessionId, [sessionId+exerciseId]',
      flags: '++id, sessionId, exerciseId, [sessionId+exerciseId]',
    })
    this.version(2).stores({ prefs: 'key' })
  }
}

export const db = new TrainingDB()

export async function startSession(workout: WorkoutKey, date: string): Promise<number> {
  return db.sessions.add({ workout, date, startedAt: Date.now() })
}

/** Most recent set for an exercise from any earlier session. */
export async function lastSetBefore(exerciseId: string, sessionId: number): Promise<SetLog | undefined> {
  const all = await db.sets.where('exerciseId').equals(exerciseId).toArray()
  return all
    .filter((s) => s.sessionId < sessionId)
    .sort((a, b) => a.sessionId - b.sessionId || a.setIndex - b.setIndex)
    .at(-1)
}
