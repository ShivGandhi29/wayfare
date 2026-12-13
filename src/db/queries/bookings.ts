import { getDb } from '../database'

export type BookingKind = 'flight' | 'train' | 'bus' | 'ferry' | 'hotel' | 'tour' | 'ticket' | 'other'

export type LocalBookingRow = {
  id: string
  trip_id: string
  kind: BookingKind
  title: string
  operator: string | null
  reference: string | null
  starts_at: string | null
  ends_at: string | null
  from_label: string | null
  to_label: string | null
  place_id: string | null
  cost_cents: number | null
  currency: string | null
  note: string | null
}

/**
 * Reads straight from the local mirror -- never waits on the network.
 * Unordered by design, same as getPlaces: the UI groups these by kind then
 * sorts by starts_at within each group (see bookings.tsx), so there's no
 * single SQL ORDER BY that would cover both.
 */
export async function getBookings(tripId: string): Promise<LocalBookingRow[]> {
  const db = await getDb()
  return db.getAllAsync<LocalBookingRow>(
    `SELECT id, trip_id, kind, title, operator, reference, starts_at, ends_at, from_label, to_label, place_id, cost_cents, currency, note
     FROM bookings WHERE trip_id = ? AND deleted_at IS NULL`,
    tripId
  )
}
