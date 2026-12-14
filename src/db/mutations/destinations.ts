import { v4 as uuid } from 'uuid'

import { destinationAccents } from '@/design/tokens'
import { nextSortKey } from '@/lib/sort-key'

import { getDb } from '../database'
import { enqueueMutation } from '../mutation-queue'
import { notifyLocalChange } from '../sync-events'

export type CreateDestinationInput = {
  tripId: string
  name: string
  countryCode?: string | null
  /** Set to another destination's id to nest this one as a city under that country. */
  parentId?: string | null
  createdBy: string
}

/**
 * Same shape as createTrip: write the local mirror immediately, queue the
 * insert for Supabase, never await the network. Accent and sort are both
 * computed from the current local list -- correct even while offline,
 * since local is the source of truth for "what destinations does this trip
 * already have."
 */
export async function createDestination(input: CreateDestinationInput): Promise<string> {
  const db = await getDb()

  const existing = await db.getAllAsync<{ accent: string; sort: string }>(
    'SELECT accent, sort FROM destinations WHERE trip_id = ? AND deleted_at IS NULL ORDER BY sort ASC',
    input.tripId
  )

  const id = uuid()
  const now = new Date().toISOString()
  const accent = destinationAccents[existing.length % destinationAccents.length]
  const sort = nextSortKey(existing.length > 0 ? existing[existing.length - 1].sort : null)
  const countryCode = input.countryCode || null
  const parentId = input.parentId || null

  await db.runAsync(
    'INSERT INTO destinations (id, trip_id, name, local_name, accent, country_code, parent_id, sort, updated_at, deleted_at) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, NULL)',
    id,
    input.tripId,
    input.name,
    accent,
    countryCode,
    parentId,
    sort,
    now
  )

  await enqueueMutation('destinations', 'insert', id, {
    id,
    trip_id: input.tripId,
    name: input.name,
    accent,
    country_code: countryCode,
    parent_id: parentId,
    sort,
    created_by: input.createdBy,
  })

  notifyLocalChange()
  return id
}
