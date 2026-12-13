import { supabase } from '@/lib/supabase'
import { timeoutSignal } from '@/lib/timeout-signal'

import { getDb } from './database'
import { notifyLocalChange } from './sync-events'

const QUERY_TIMEOUT_MS = 10000

type RemoteTripRow = {
  id: string
  title: string
  start_date: string
  end_date: string
  updated_at: string
  deleted_at: string | null
}

/**
 * Last-write-wins on the way in: only overwrites the local row if the
 * incoming updated_at is at least as new. Guards against an out-of-order
 * realtime delivery clobbering a more recent local optimistic write before
 * this device's own insert has round-tripped back from Supabase yet.
 */
async function upsertLocalTrip(row: RemoteTripRow) {
  const db = await getDb()
  await db.runAsync(
    `INSERT INTO trips (id, title, start_date, end_date, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title,
       start_date = excluded.start_date,
       end_date = excluded.end_date,
       updated_at = excluded.updated_at,
       deleted_at = excluded.deleted_at
     WHERE excluded.updated_at >= trips.updated_at`,
    row.id,
    row.title,
    row.start_date,
    row.end_date,
    row.updated_at,
    row.deleted_at
  )
}

async function removeLocalTrip(id: string) {
  const db = await getDb()
  await db.runAsync('DELETE FROM trips WHERE id = ?', id)
}

/**
 * Full refetch of every trip this user can read, upserted into the local
 * mirror. Runs once per session and again whenever connectivity comes back
 * after a stretch offline -- the realtime subscription below is what keeps
 * things current in between, this is just the catch-up.
 */
export async function pullTrips(): Promise<void> {
  const { data, error } = await supabase
    .from('trips')
    .select('id, title, start_date, end_date, updated_at, deleted_at')
    .abortSignal(timeoutSignal(QUERY_TIMEOUT_MS))

  if (error) {
    console.warn('pullTrips failed:', error.message)
    return
  }

  for (const row of data ?? []) {
    await upsertLocalTrip(row)
  }
  notifyLocalChange()
}

/**
 * Applies every insert/update/delete another member's device makes into
 * the local mirror as it happens. Requires `trips` to be in the
 * supabase_realtime publication (docs/schema.sql) -- RLS still gates what
 * this connection actually receives, same as any other request. Returns an
 * unsubscribe function.
 */
export function subscribeTripsRealtime(): () => void {
  const channel = supabase
    .channel('trips-sync')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'trips' }, async (payload) => {
      if (payload.eventType === 'DELETE') {
        await removeLocalTrip((payload.old as { id: string }).id)
      } else {
        await upsertLocalTrip(payload.new as RemoteTripRow)
      }
      notifyLocalChange()
    })
    .subscribe()

  return () => {
    supabase.removeChannel(channel)
  }
}

type RemoteDestinationRow = {
  id: string
  trip_id: string
  name: string
  local_name: string | null
  accent: string
  sort: string
  updated_at: string
  deleted_at: string | null
}

async function upsertLocalDestination(row: RemoteDestinationRow) {
  const db = await getDb()
  await db.runAsync(
    `INSERT INTO destinations (id, trip_id, name, local_name, accent, sort, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       local_name = excluded.local_name,
       accent = excluded.accent,
       sort = excluded.sort,
       updated_at = excluded.updated_at,
       deleted_at = excluded.deleted_at
     WHERE excluded.updated_at >= destinations.updated_at`,
    row.id,
    row.trip_id,
    row.name,
    row.local_name,
    row.accent,
    row.sort,
    row.updated_at,
    row.deleted_at
  )
}

async function removeLocalDestination(id: string) {
  const db = await getDb()
  await db.runAsync('DELETE FROM destinations WHERE id = ?', id)
}

/**
 * Scoped to one trip, unlike pullTrips -- a trip screen only ever needs
 * this one trip's destinations, not every destination across every trip
 * the user belongs to. Called when a trip screen opens.
 */
export async function pullDestinations(tripId: string): Promise<void> {
  const { data, error } = await supabase
    .from('destinations')
    .select('id, trip_id, name, local_name, accent, sort, updated_at, deleted_at')
    .eq('trip_id', tripId)
    .abortSignal(timeoutSignal(QUERY_TIMEOUT_MS))

  if (error) {
    console.warn('pullDestinations failed:', error.message)
    return
  }

  for (const row of data ?? []) {
    await upsertLocalDestination(row)
  }
  notifyLocalChange()
}

/** Same shape as subscribeTripsRealtime, filtered server-side to one trip. */
export function subscribeDestinationsRealtime(tripId: string): () => void {
  const channel = supabase
    .channel(`destinations-sync-${tripId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'destinations', filter: `trip_id=eq.${tripId}` },
      async (payload) => {
        if (payload.eventType === 'DELETE') {
          await removeLocalDestination((payload.old as { id: string }).id)
        } else {
          await upsertLocalDestination(payload.new as RemoteDestinationRow)
        }
        notifyLocalChange()
      }
    )
    .subscribe()

  return () => {
    supabase.removeChannel(channel)
  }
}

type RemoteDayRow = {
  id: string
  trip_id: string
  destination_id: string | null
  date: string
  headline: string | null
  short_label: string | null
  tag: string | null
  is_day_trip: boolean
  notes: string | null
  updated_at: string
  deleted_at: string | null
}

async function upsertLocalDay(row: RemoteDayRow) {
  const db = await getDb()
  await db.runAsync(
    `INSERT INTO days (id, trip_id, destination_id, date, headline, short_label, tag, is_day_trip, notes, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       destination_id = excluded.destination_id,
       date = excluded.date,
       headline = excluded.headline,
       short_label = excluded.short_label,
       tag = excluded.tag,
       is_day_trip = excluded.is_day_trip,
       notes = excluded.notes,
       updated_at = excluded.updated_at,
       deleted_at = excluded.deleted_at
     WHERE excluded.updated_at >= days.updated_at`,
    row.id,
    row.trip_id,
    row.destination_id,
    row.date,
    row.headline,
    row.short_label,
    row.tag,
    row.is_day_trip ? 1 : 0,
    row.notes,
    row.updated_at,
    row.deleted_at
  )
}

async function removeLocalDay(id: string) {
  const db = await getDb()
  await db.runAsync('DELETE FROM days WHERE id = ?', id)
}

/** Scoped to one trip, same reasoning as pullDestinations. */
export async function pullDays(tripId: string): Promise<void> {
  const { data, error } = await supabase
    .from('days')
    .select('id, trip_id, destination_id, date, headline, short_label, tag, is_day_trip, notes, updated_at, deleted_at')
    .eq('trip_id', tripId)
    .abortSignal(timeoutSignal(QUERY_TIMEOUT_MS))

  if (error) {
    console.warn('pullDays failed:', error.message)
    return
  }

  for (const row of data ?? []) {
    await upsertLocalDay(row)
  }
  notifyLocalChange()
}

/** Same shape as subscribeDestinationsRealtime. */
export function subscribeDaysRealtime(tripId: string): () => void {
  const channel = supabase
    .channel(`days-sync-${tripId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'days', filter: `trip_id=eq.${tripId}` },
      async (payload) => {
        if (payload.eventType === 'DELETE') {
          await removeLocalDay((payload.old as { id: string }).id)
        } else {
          await upsertLocalDay(payload.new as RemoteDayRow)
        }
        notifyLocalChange()
      }
    )
    .subscribe()

  return () => {
    supabase.removeChannel(channel)
  }
}
