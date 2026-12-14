import { getDb } from '../database'

export type LocalDestinationRow = {
  id: string
  name: string
  local_name: string | null
  accent: string
  country_code: string | null
  /** Set when this destination is a city nested under the country destination with this id; null on the country row itself. */
  parent_id: string | null
  sort: string
}

/** Reads straight from the local mirror -- never waits on the network. */
export async function getDestinations(tripId: string): Promise<LocalDestinationRow[]> {
  const db = await getDb()
  return db.getAllAsync<LocalDestinationRow>(
    'SELECT id, name, local_name, accent, country_code, parent_id, sort FROM destinations WHERE trip_id = ? AND deleted_at IS NULL ORDER BY sort ASC',
    tripId
  )
}
