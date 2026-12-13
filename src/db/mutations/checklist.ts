import { v4 as uuid } from 'uuid'

import { nextSortKey } from '@/lib/sort-key'

import { getDb } from '../database'
import { enqueueMutation } from '../mutation-queue'
import { notifyLocalChange } from '../sync-events'

export type CreateChecklistItemInput = {
  tripId: string
  title: string
  dueLabel?: string | null
  dueAt?: string | null
  note?: string | null
  placeId?: string | null
  externalUrl?: string | null
  createdBy: string
}

/**
 * Same shape as createDestination/createDayItem: write the local mirror
 * immediately, queue the insert for Supabase, never await the network. Sort
 * appends to the end of the whole trip's checklist -- unlike day_items,
 * there's no sub-grouping to order within.
 */
export async function createChecklistItem(input: CreateChecklistItemInput): Promise<string> {
  const db = await getDb()

  const existing = await db.getAllAsync<{ sort: string }>(
    'SELECT sort FROM checklist_items WHERE trip_id = ? AND deleted_at IS NULL ORDER BY sort ASC',
    input.tripId
  )

  const id = uuid()
  const now = new Date().toISOString()
  const sort = nextSortKey(existing.length > 0 ? existing[existing.length - 1].sort : null)
  const dueLabel = input.dueLabel || null
  const dueAt = input.dueAt || null
  const note = input.note || null
  const placeId = input.placeId || null
  const externalUrl = input.externalUrl || null

  await db.runAsync(
    `INSERT INTO checklist_items (id, trip_id, title, due_label, due_at, note, place_id, external_url, done_at, sort, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL)`,
    id,
    input.tripId,
    input.title,
    dueLabel,
    dueAt,
    note,
    placeId,
    externalUrl,
    sort,
    now
  )

  await enqueueMutation('checklist_items', 'insert', id, {
    id,
    trip_id: input.tripId,
    title: input.title,
    due_label: dueLabel,
    due_at: dueAt,
    note,
    place_id: placeId,
    external_url: externalUrl,
    sort,
    created_by: input.createdBy,
  })

  notifyLocalChange()
  return id
}

/** Toggles done_at between now and null -- the only "edit" this table's UI offers beyond delete. */
export async function toggleChecklistItemDone(id: string, done: boolean): Promise<void> {
  const db = await getDb()
  const now = new Date().toISOString()
  const doneAt = done ? now : null
  await db.runAsync('UPDATE checklist_items SET done_at = ?, updated_at = ? WHERE id = ?', doneAt, now, id)
  await enqueueMutation('checklist_items', 'update', id, { done_at: doneAt })
  notifyLocalChange()
}

export async function deleteChecklistItem(id: string): Promise<void> {
  const db = await getDb()
  await db.runAsync('UPDATE checklist_items SET deleted_at = ? WHERE id = ?', new Date().toISOString(), id)
  await enqueueMutation('checklist_items', 'delete', id, {})
  notifyLocalChange()
}
