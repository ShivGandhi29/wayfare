import { getDb } from '../database'

export type PlaceCategory =
  | 'stay'
  | 'sight'
  | 'food'
  | 'night'
  | 'daytrip'
  | 'transit'
  | 'shop'
  | 'other'
  | 'tech'

export type LocalPlaceRow = {
  id: string
  destination_id: string | null
  name: string
  local_name: string | null
  category: PlaceCategory
  note: string | null
  lat: number | null
  lng: number | null
  maps_query: string | null
  booking_hint: string | null
  external_url: string | null
}

/**
 * Reads straight from the local mirror -- never waits on the network.
 * Unordered by design: the UI groups these by destination then category
 * (see src/app/trip/[id]/places.tsx), so there's no single sort order that
 * would matter here the way day_items' per-slot sort does.
 */
export async function getPlaces(tripId: string): Promise<LocalPlaceRow[]> {
  const db = await getDb()
  return db.getAllAsync<LocalPlaceRow>(
    `SELECT id, destination_id, name, local_name, category, note, lat, lng, maps_query, booking_hint, external_url
     FROM places WHERE trip_id = ? AND deleted_at IS NULL`,
    tripId
  )
}
