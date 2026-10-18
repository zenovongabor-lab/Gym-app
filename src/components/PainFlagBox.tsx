import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'

export function PainFlagBox({ sessionId, exerciseId }: { sessionId: number; exerciseId: string }) {
  const flags = useLiveQuery(() => db.flags.where({ sessionId, exerciseId }).toArray(), [sessionId, exerciseId])
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')

  async function save() {
    await db.flags.add({ sessionId, exerciseId, note: note.trim(), createdAt: Date.now() })
    setNote('')
    setOpen(false)
  }

  const flagged = (flags?.length ?? 0) > 0

  return (
    <div className="pain">
      {(open || flagged) && (
        <p className="pain-message" role="alert">
          Stop this exercise. Don't train through pain or dizziness. Rest, and if it doesn't go away,
          tell a parent or coach, or check with a professional.
        </p>
      )}
      {flags?.map((f) => (
        <p key={f.id} className="pain-note">⚠️ {f.note || 'Pain / dizziness flagged'}</p>
      ))}
      {open ? (
        <div className="pain-form">
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="What did you feel, and where? (optional)"
            rows={2}
          />
          <div className="row-buttons">
            <button className="btn" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn btn-warn" onClick={save}>Save note</button>
          </div>
        </div>
      ) : (
        <button className="btn btn-ghost btn-small" onClick={() => setOpen(true)}>
          Pain or dizziness?
        </button>
      )}
    </div>
  )
}
