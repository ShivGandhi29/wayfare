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
