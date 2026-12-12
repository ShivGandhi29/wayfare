import { getDb } from '../database'

export type LocalDestinationRow = {
  id: string
  name: string
  local_name: string | null
  accent: string
  sort: string
}

/** Reads straight from the local mirror -- never waits on the network. */
export async function getDestinations(tripId: string): Promise<LocalDestinationRow[]> {
  const db = await getDb()
  return db.getAllAsync<LocalDestinationRow>(
    'SELECT id, name, local_name, accent, sort FROM destinations WHERE trip_id = ? AND deleted_at IS NULL ORDER BY sort ASC',
    tripId
  )
}
