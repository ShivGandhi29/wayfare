import { getDb } from '../database'

export type LocalIdeaRow = {
  id: string
  trip_id: string
  title: string
  note: string | null
  place_id: string | null
  sort: string
}

/** Reads straight from the local mirror -- never waits on the network. Ordered by sort, same as checklist_items. */
export async function getIdeas(tripId: string): Promise<LocalIdeaRow[]> {
  const db = await getDb()
  return db.getAllAsync<LocalIdeaRow>(
    `SELECT id, trip_id, title, note, place_id, sort
     FROM ideas WHERE trip_id = ? AND deleted_at IS NULL ORDER BY sort ASC`,
    tripId
  )
}
