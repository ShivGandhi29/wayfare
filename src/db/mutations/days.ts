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
 * A separate "does this date already exist" SELECT before the INSERT looks
 * right but isn't atomic -- two overlapping calls for the same date (e.g.
 * the trip overview staying mounted twice at once under Expo Router's
 * stack, each with its own load()) can both pass the SELECT before either
 * reaches the INSERT, and the loser then throws a raw, uncaught UNIQUE
 * constraint error instead of the handled DuplicateDayError. Folding the
 * check into the INSERT itself via ON CONFLICT closes that window: SQLite
 * resolves it as a single atomic statement, so there's no gap for a second
 * caller to land in. This targets days_trip_date_active (the partial
 * UNIQUE(trip_id, date) WHERE deleted_at IS NULL index from schema.ts)
 * explicitly, since a plain ON CONFLICT(trip_id, date) wouldn't match a
 * partial index. It also sidesteps web's unhelpful generic "Error
 * finalizing statement" on constraint failures, since there's no
 * constraint violation left to throw -- just a run with zero changes.
 */
async function insertDayLocally(input: CreateDayInput): Promise<string> {
  const db = await getDb()

  const id = uuid()
  const now = new Date().toISOString()

  const result = await db.runAsync(
    `INSERT INTO days (id, trip_id, destination_id, date, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, NULL)
     ON CONFLICT (trip_id, date) WHERE deleted_at IS NULL DO NOTHING`,
    id,
    input.tripId,
    input.destinationId,
    input.date,
    now
  )
  if (result.changes === 0) {
    throw new DuplicateDayError(input.date)
  }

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

/** The short per-day caption shown on the trip hero's day strip, e.g. "Arrive" or "Fly home". */
export async function updateDayShortLabel(dayId: string, shortLabel: string): Promise<void> {
  const db = await getDb()
  const now = new Date().toISOString()
  const value = shortLabel.trim() || null
  await db.runAsync('UPDATE days SET short_label = ?, updated_at = ? WHERE id = ?', value, now, dayId)
  await enqueueMutation('days', 'update', dayId, { short_label: value })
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
