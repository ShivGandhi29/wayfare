import { getDb } from '../database'

export type LocalDayRow = {
  id: string
  destination_id: string | null
  date: string
  headline: string | null
  short_label: string | null
  tag: string | null
  is_day_trip: 0 | 1
  notes: string | null
}

/** Reads straight from the local mirror -- never waits on the network. */
export async function getDays(tripId: string): Promise<LocalDayRow[]> {
  const db = await getDb()
  return db.getAllAsync<LocalDayRow>(
    'SELECT id, destination_id, date, headline, short_label, tag, is_day_trip, notes FROM days WHERE trip_id = ? AND deleted_at IS NULL ORDER BY date ASC',
    tripId
  )
}
