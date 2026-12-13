import { getDb } from '../database'

export type DaySlot = 'morning' | 'afternoon' | 'evening' | 'transport' | 'food'

export type LocalDayItemRow = {
  id: string
  day_id: string
  slot: DaySlot
  place_id: string | null
  text: string | null
  sort: string
}

/**
 * Reads straight from the local mirror -- never waits on the network.
 * Ordered by sort only, not slot -- callers group by slot themselves
 * against a fixed five-slot order, so the SQL order doesn't need to match.
 */
export async function getDayItems(dayId: string): Promise<LocalDayItemRow[]> {
  const db = await getDb()
  return db.getAllAsync<LocalDayItemRow>(
    'SELECT id, day_id, slot, place_id, text, sort FROM day_items WHERE day_id = ? AND deleted_at IS NULL ORDER BY sort ASC',
    dayId
  )
}

export type PlaceDayReference = { place_id: string; date: string; headline: string | null }

/**
 * One trip-wide join, not a per-day getDayItems loop -- the map screen's "on
 * your plan" backlink needs every day a place is referenced from, and a
 * trip's day count makes N+1 queries wasteful for something read on every
 * pin tap.
 */
export async function getPlaceDayReferences(tripId: string): Promise<PlaceDayReference[]> {
  const db = await getDb()
  return db.getAllAsync<PlaceDayReference>(
    `SELECT day_items.place_id as place_id, days.date as date, days.headline as headline
     FROM day_items JOIN days ON day_items.day_id = days.id
     WHERE day_items.trip_id = ? AND day_items.place_id IS NOT NULL
       AND day_items.deleted_at IS NULL AND days.deleted_at IS NULL
     ORDER BY days.date ASC`,
    tripId
  )
}
