import { getDb } from '../database'

export type DaySlot = 'morning' | 'afternoon' | 'evening' | 'transport' | 'food'

export type LocalDayItemRow = {
  id: string
  day_id: string
  slot: DaySlot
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
    'SELECT id, day_id, slot, text, sort FROM day_items WHERE day_id = ? AND deleted_at IS NULL ORDER BY sort ASC',
    dayId
  )
}
