import { getDb } from '../database'

export type LocalChecklistItemRow = {
  id: string
  trip_id: string
  title: string
  due_label: string | null
  due_at: string | null
  note: string | null
  place_id: string | null
  external_url: string | null
  done_at: string | null
  sort: string
}

/** Reads straight from the local mirror -- never waits on the network. Ordered by sort, same as day_items/destinations. */
export async function getChecklistItems(tripId: string): Promise<LocalChecklistItemRow[]> {
  const db = await getDb()
  return db.getAllAsync<LocalChecklistItemRow>(
    `SELECT id, trip_id, title, due_label, due_at, note, place_id, external_url, done_at, sort
     FROM checklist_items WHERE trip_id = ? AND deleted_at IS NULL ORDER BY sort ASC`,
    tripId
  )
}
