import { v4 as uuid } from 'uuid'

import { enumerateDates } from '@/lib/dates'

import { getDb } from '../database'
import { enqueueMutation } from '../mutation-queue'
import type { LocalDayRow } from '../queries/days'
import { notifyLocalChange } from '../sync-events'

export type CreateDayInput = {
  tripId: string
  date: string
  destinationId: string | null
  createdBy: string
}

/** Thrown when a day already exists on that date for this trip. */
export class DuplicateDayError extends Error {
  constructor(date: string) {
    super(`A day already exists on ${date}.`)
  }
}

/**
 * Same shape as createTrip/createDestination: write the local mirror
 * immediately, queue the insert for Supabase, never await the network.
 * Does not notify on its own -- see createDay/applyDaySync below for why.
 *
 * Checks the UNIQUE(trip_id, date) constraint itself first, rather than
 * attempting the insert and catching the violation -- expo-sqlite's web
 * (wasm) build throws a generic "Error finalizing statement" on any
 * constraint failure with no indication of which constraint or why, so
 * message-sniffing the error can't reliably tell a duplicate date apart
 * from any other failure there. A pre-check sidesteps that entirely and
 * works identically on every platform.
 */
async function insertDayLocally(input: CreateDayInput): Promise<string> {
  const db = await getDb()

  const existing = await db.getFirstAsync(
    'SELECT 1 FROM days WHERE trip_id = ? AND date = ? AND deleted_at IS NULL',
    input.tripId,
    input.date
  )
  if (existing) {
    throw new DuplicateDayError(input.date)
  }

  const id = uuid()
  const now = new Date().toISOString()

  await db.runAsync(
    'INSERT INTO days (id, trip_id, destination_id, date, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, NULL)',
    id,
    input.tripId,
    input.destinationId,
    input.date,
    now
  )

  await enqueueMutation('days', 'insert', id, {
    id,
    trip_id: input.tripId,
    destination_id: input.destinationId,
    date: input.date,
    created_by: input.createdBy,
  })

  return id
}

export async function createDay(input: CreateDayInput): Promise<string> {
  const id = await insertDayLocally(input)
  notifyLocalChange()
  return id
}

/** Soft-deletes locally (hides it immediately, still counts for the UNIQUE(trip_id, date) check) and queues a real delete for Supabase. Does not notify on its own -- see deleteDay/applyDaySync below. */
async function deleteDayLocally(dayId: string): Promise<void> {
  const db = await getDb()
  await db.runAsync('UPDATE days SET deleted_at = ? WHERE id = ?', new Date().toISOString(), dayId)
  await enqueueMutation('days', 'delete', dayId, {})
}

export async function deleteDay(dayId: string): Promise<void> {
  await deleteDayLocally(dayId)
  notifyLocalChange()
}

export async function updateDayDestination(dayId: string, destinationId: string | null): Promise<void> {
  const db = await getDb()
  const now = new Date().toISOString()
  await db.runAsync('UPDATE days SET destination_id = ?, updated_at = ? WHERE id = ?', destinationId, now, dayId)
  await enqueueMutation('days', 'update', dayId, { destination_id: destinationId })
  notifyLocalChange()
}

/** A day counts as having content worth asking about before it's dropped -- anything a user put there on purpose, not just the date itself. */
export function hasDayContent(day: LocalDayRow): boolean {
  return (
    day.destination_id !== null ||
    day.headline !== null ||
    day.short_label !== null ||
    day.tag !== null ||
    day.is_day_trip === 1 ||
    day.notes !== null
  )
}

export type DaySyncPlan = {
  datesToAdd: string[]
  daysToRemove: LocalDayRow[]
}

/**
 * Pure diff between a trip's days and its current date range -- no DB
 * access, so the caller can inspect daysToRemove (and decide whether to
 * confirm with the user) before anything actually changes. Dates already
 * covered by an existing day are left alone either way.
 */
export function planDaySync(existingDays: LocalDayRow[], startDate: string, endDate: string): DaySyncPlan {
  const inRange = new Set(enumerateDates(startDate, endDate))
  const existingDates = new Set(existingDays.map((d) => d.date))
  return {
    datesToAdd: [...inRange].filter((date) => !existingDates.has(date)),
    daysToRemove: existingDays.filter((d) => !inRange.has(d.date)),
  }
}

/**
 * Carries out a plan from planDaySync: one day per added date (no
 * destination yet -- that's assigned afterward, per day), one delete per
 * removed day. Notifies once at the end, not once per row -- notifying
 * mid-batch let a trip screen still mid-reload re-trigger its own load()
 * before this loop finished, racing a second, overlapping copy of this
 * same batch against the first.
 *
 * A date hitting DuplicateDayError here is exactly that kind of race, not
 * a real bug: the plan was computed from a day list that's gone stale
 * because another in-flight sync for the same trip (e.g. the one a trip
 * date change triggers alongside its own explicit reload) already added
 * it. Skip it and move on rather than aborting the rest of the batch.
 */
export async function applyDaySync(tripId: string, createdBy: string, plan: DaySyncPlan): Promise<void> {
  for (const date of plan.datesToAdd) {
    try {
      await insertDayLocally({ tripId, date, destinationId: null, createdBy })
    } catch (e) {
      if (!(e instanceof DuplicateDayError)) throw e
    }
  }
  for (const day of plan.daysToRemove) {
    await deleteDayLocally(day.id)
  }
  if (plan.datesToAdd.length > 0 || plan.daysToRemove.length > 0) {
    notifyLocalChange()
  }
}
