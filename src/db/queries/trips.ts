import { getDb } from '../database'

export type LocalTripRow = {
  id: string
  title: string
  start_date: string
  end_date: string
}

/** Reads straight from the local mirror -- never waits on the network. */
export async function getTrips(): Promise<LocalTripRow[]> {
  const db = await getDb()
  return db.getAllAsync<LocalTripRow>(
    'SELECT id, title, start_date, end_date FROM trips WHERE deleted_at IS NULL ORDER BY start_date ASC'
  )
}

export async function getTrip(id: string): Promise<LocalTripRow | null> {
  const db = await getDb()
  return db.getFirstAsync<LocalTripRow>(
    'SELECT id, title, start_date, end_date FROM trips WHERE id = ? AND deleted_at IS NULL',
    id
  )
}
