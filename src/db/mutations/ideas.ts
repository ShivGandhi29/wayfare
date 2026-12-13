import { v4 as uuid } from 'uuid'

import { nextSortKey } from '@/lib/sort-key'

import { getDb } from '../database'
import { enqueueMutation } from '../mutation-queue'
import { notifyLocalChange } from '../sync-events'

export type CreateIdeaInput = {
  tripId: string
  title: string
  note?: string | null
  placeId?: string | null
  createdBy: string
}

/**
 * Same shape as createChecklistItem: write the local mirror immediately,
 * queue the insert for Supabase, never await the network. Sort appends to
 * the end of the whole trip's wishlist -- no sub-grouping to order within.
 */
export async function createIdea(input: CreateIdeaInput): Promise<string> {
  const db = await getDb()

  const existing = await db.getAllAsync<{ sort: string }>(
    'SELECT sort FROM ideas WHERE trip_id = ? AND deleted_at IS NULL ORDER BY sort ASC',
    input.tripId
  )

  const id = uuid()
  const now = new Date().toISOString()
  const sort = nextSortKey(existing.length > 0 ? existing[existing.length - 1].sort : null)
  const note = input.note || null
  const placeId = input.placeId || null

  await db.runAsync(
    `INSERT INTO ideas (id, trip_id, title, note, place_id, sort, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
    id,
    input.tripId,
    input.title,
    note,
    placeId,
    sort,
    now
  )

  await enqueueMutation('ideas', 'insert', id, {
    id,
    trip_id: input.tripId,
    title: input.title,
    note,
    place_id: placeId,
    sort,
    created_by: input.createdBy,
  })

  notifyLocalChange()
  return id
}

export async function deleteIdea(id: string): Promise<void> {
  const db = await getDb()
  await db.runAsync('UPDATE ideas SET deleted_at = ? WHERE id = ?', new Date().toISOString(), id)
  await enqueueMutation('ideas', 'delete', id, {})
  notifyLocalChange()
}
