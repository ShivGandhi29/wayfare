import { v4 as uuid } from 'uuid'

import { getDb } from '../database'
import { enqueueMutation } from '../mutation-queue'
import { notifyLocalChange } from '../sync-events'

export type CreateTripInput = {
  title: string
  startDate: string
  endDate: string
  ownerId: string
}

/**
 * Writes the local mirror immediately -- the new trip shows up in the list
 * with zero network wait, airplane mode included -- then queues the insert
 * for Supabase. Never awaits the network itself; that's the whole point of
 * local being the source of truth.
 */
export async function createTrip(input: CreateTripInput): Promise<string> {
  const id = uuid()
  const now = new Date().toISOString()

  const db = await getDb()
  await db.runAsync(
    'INSERT INTO trips (id, title, start_date, end_date, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, NULL)',
    id,
    input.title,
    input.startDate,
    input.endDate,
    now
  )

  await enqueueMutation('trips', 'insert', id, {
    id,
    owner_id: input.ownerId,
    created_by: input.ownerId,
    title: input.title,
    start_date: input.startDate,
    end_date: input.endDate,
  })

  notifyLocalChange()
  return id
}

/** Thrown when the end date is before the start date -- checked here so the user sees it immediately, not after a round trip to the server's own trip_dates constraint. */
export class InvalidDateRangeError extends Error {
  constructor() {
    super('End date must be on or after the start date.')
  }
}

/**
 * Same local-first shape as createTrip: write the mirror immediately,
 * queue an 'update' (not another 'insert' -- see src/db/mutation-queue.ts
 * for why that distinction matters for a partial payload like this one).
 */
export async function updateTripDates(input: { tripId: string; startDate: string; endDate: string }): Promise<void> {
  if (input.endDate < input.startDate) {
    throw new InvalidDateRangeError()
  }

  const now = new Date().toISOString()
  const db = await getDb()
  await db.runAsync(
    'UPDATE trips SET start_date = ?, end_date = ?, updated_at = ? WHERE id = ?',
    input.startDate,
    input.endDate,
    now,
    input.tripId
  )

  await enqueueMutation('trips', 'update', input.tripId, {
    start_date: input.startDate,
    end_date: input.endDate,
  })

  notifyLocalChange()
}

/** Thrown when a trip title is blank -- unlike subtitle, title is not-null in the schema. */
export class EmptyTripTitleError extends Error {
  constructor() {
    super('Trip name cannot be empty.')
  }
}

/** The big heading at the top of the trip hero. */
export async function updateTripTitle(input: { tripId: string; title: string }): Promise<void> {
  const title = input.title.trim()
  if (!title) {
    throw new EmptyTripTitleError()
  }

  const now = new Date().toISOString()
  const db = await getDb()
  await db.runAsync('UPDATE trips SET title = ?, updated_at = ? WHERE id = ?', title, now, input.tripId)

  await enqueueMutation('trips', 'update', input.tripId, { title })

  notifyLocalChange()
}

/** The description line shown under the title in the trip hero. */
export async function updateTripSubtitle(input: { tripId: string; subtitle: string }): Promise<void> {
  const subtitle = input.subtitle.trim() || null
  const now = new Date().toISOString()
  const db = await getDb()
  await db.runAsync('UPDATE trips SET subtitle = ?, updated_at = ? WHERE id = ?', subtitle, now, input.tripId)

  await enqueueMutation('trips', 'update', input.tripId, { subtitle })

  notifyLocalChange()
}
