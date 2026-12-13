import { v4 as uuid } from 'uuid'

import { nextSortKey } from '@/lib/sort-key'

import { getDb } from '../database'
import { enqueueMutation } from '../mutation-queue'
import type { DaySlot } from '../queries/day-items'
import { notifyLocalChange } from '../sync-events'

export type CreateDayItemInput = {
  tripId: string
  dayId: string
  slot: DaySlot
  text?: string | null
  placeId?: string | null
  createdBy: string
}

/**
 * Same shape as createDestination: write the local mirror immediately,
 * queue the insert for Supabase, never await the network. Sort is computed
 * from this item's own (dayId, slot) siblings specifically, not every item
 * on the day -- each slot orders independently. text can be a plain item,
 * or a note beside a place (docs/schema.sql's own words for the column) --
 * mirrors the item_has_content check constraint locally so a bad call fails
 * fast here instead of only surfacing as a permanent sync failure later.
 */
export async function createDayItem(input: CreateDayItemInput): Promise<string> {
  const text = input.text?.trim() || null
  const placeId = input.placeId ?? null
  if (!text && !placeId) {
    throw new Error('createDayItem requires text, a placeId, or both')
  }

  const db = await getDb()

  const existing = await db.getAllAsync<{ sort: string }>(
    'SELECT sort FROM day_items WHERE day_id = ? AND slot = ? AND deleted_at IS NULL ORDER BY sort ASC',
    input.dayId,
    input.slot
  )

  const id = uuid()
  const now = new Date().toISOString()
  const sort = nextSortKey(existing.length > 0 ? existing[existing.length - 1].sort : null)

  await db.runAsync(
    `INSERT INTO day_items (id, trip_id, day_id, slot, place_id, text, kind, origin, rationale, sort, accepted_at, accepted_by, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, 'plan', 'user', NULL, ?, NULL, NULL, ?, NULL)`,
    id,
    input.tripId,
    input.dayId,
    input.slot,
    placeId,
    text,
    sort,
    now
  )

  await enqueueMutation('day_items', 'insert', id, {
    id,
    trip_id: input.tripId,
    day_id: input.dayId,
    slot: input.slot,
    place_id: placeId,
    text,
    kind: 'plan',
    origin: 'user',
    sort,
    created_by: input.createdBy,
  })

  notifyLocalChange()
  return id
}

export type CreateSuggestedDayItemInput = {
  tripId: string
  dayId: string
  slot: DaySlot
  placeId?: string | null
  text?: string | null
  rationale: string
}

/**
 * The only producer of kind='suggestion' rows (docs/ai-layer.md's "nothing
 * writes directly" rule) -- origin is always 'ai', never a user, and there's
 * no acceptedBy/createdBy since nobody confirmed it yet. Accepting or
 * dismissing it afterwards goes through acceptSuggestion/dismissSuggestion
 * below, same as the review queue.
 */
export async function createSuggestedDayItem(input: CreateSuggestedDayItemInput): Promise<string> {
  const text = input.text?.trim() || null
  const placeId = input.placeId ?? null
  if (!text && !placeId) {
    throw new Error('createSuggestedDayItem requires text, a placeId, or both')
  }

  const db = await getDb()

  const existing = await db.getAllAsync<{ sort: string }>(
    'SELECT sort FROM day_items WHERE day_id = ? AND slot = ? AND deleted_at IS NULL ORDER BY sort ASC',
    input.dayId,
    input.slot
  )

  const id = uuid()
  const now = new Date().toISOString()
  const sort = nextSortKey(existing.length > 0 ? existing[existing.length - 1].sort : null)

  await db.runAsync(
    `INSERT INTO day_items (id, trip_id, day_id, slot, place_id, text, kind, origin, rationale, sort, accepted_at, accepted_by, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, 'suggestion', 'ai', ?, ?, NULL, NULL, ?, NULL)`,
    id,
    input.tripId,
    input.dayId,
    input.slot,
    placeId,
    text,
    input.rationale,
    sort,
    now
  )

  await enqueueMutation('day_items', 'insert', id, {
    id,
    trip_id: input.tripId,
    day_id: input.dayId,
    slot: input.slot,
    place_id: placeId,
    text,
    kind: 'suggestion',
    origin: 'ai',
    rationale: input.rationale,
    sort,
  })

  notifyLocalChange()
  return id
}

export async function updateDayItemText(id: string, text: string): Promise<void> {
  const db = await getDb()
  const now = new Date().toISOString()
  await db.runAsync('UPDATE day_items SET text = ?, updated_at = ? WHERE id = ?', text, now, id)
  await enqueueMutation('day_items', 'update', id, { text })
  notifyLocalChange()
}

export async function deleteDayItem(id: string): Promise<void> {
  const db = await getDb()
  await db.runAsync('UPDATE day_items SET deleted_at = ? WHERE id = ?', new Date().toISOString(), id)
  await enqueueMutation('day_items', 'delete', id, {})
  notifyLocalChange()
}

/** Turns an AI suggestion into a real plan item (docs/ai-layer.md's "nothing writes directly" rule). */
export async function acceptSuggestion(id: string, acceptedBy: string): Promise<void> {
  const db = await getDb()
  const now = new Date().toISOString()
  await db.runAsync(
    `UPDATE day_items SET kind = 'plan', accepted_at = ?, accepted_by = ?, updated_at = ? WHERE id = ?`,
    now,
    acceptedBy,
    now,
    id
  )
  await enqueueMutation('day_items', 'update', id, { kind: 'plan', accepted_at: now, accepted_by: acceptedBy })
  notifyLocalChange()
}

/** Dismissing a suggestion soft-deletes it, same as any other removal. */
export async function dismissSuggestion(id: string): Promise<void> {
  await deleteDayItem(id)
}
