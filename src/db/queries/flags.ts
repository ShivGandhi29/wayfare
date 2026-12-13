import { getDb } from '../database'

export type FlagSeverity = 'info' | 'warn' | 'blocker'

export type LocalFlagRow = {
  id: string
  trip_id: string
  subject_type: string
  subject_id: string | null
  severity: FlagSeverity
  title: string
  body: string
  resolved_at: string | null
  dismissed_at: string | null
}

/** Reads straight from the local mirror -- never waits on the network. Only the still-open ones, for the review queue. */
export async function getOpenFlags(tripId: string): Promise<LocalFlagRow[]> {
  const db = await getDb()
  return db.getAllAsync<LocalFlagRow>(
    `SELECT id, trip_id, subject_type, subject_id, severity, title, body, resolved_at, dismissed_at
     FROM flags
     WHERE trip_id = ? AND deleted_at IS NULL AND resolved_at IS NULL AND dismissed_at IS NULL
     ORDER BY updated_at DESC`,
    tripId
  )
}
