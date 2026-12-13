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

  // A day created locally (e.g. the trip screen's own "ensure a day exists
  // for every date in range" sync) can land under a different id than the
  // one Supabase already has for that date, if it ran before this pull/
  // realtime apply caught up. ON CONFLICT(id) below can't catch that --
  // it's a different id tripping the *other* unique constraint, the
  // partial UNIQUE(trip_id, date) one -- and would otherwise throw an
  // uncaught violation straight out of this function. The incoming remote
  // row is authoritative (it's already landed in Postgres), so clear any
  // local-only impostor for the same date out of the way first rather than
  // letting the two collide.
  await db.runAsync(
    'DELETE FROM days WHERE trip_id = ? AND date = ? AND id != ? AND deleted_at IS NULL',
    row.trip_id,
    row.date,
    row.id
  )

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

type RemoteDayItemRow = {
  id: string
  trip_id: string
  day_id: string
  slot: string
  place_id: string | null
  text: string | null
  kind: string
  origin: string
  rationale: string | null
  sort: string
  accepted_at: string | null
  accepted_by: string | null
  updated_at: string
  deleted_at: string | null
}

async function upsertLocalDayItem(row: RemoteDayItemRow) {
  const db = await getDb()
  await db.runAsync(
    `INSERT INTO day_items (id, trip_id, day_id, slot, place_id, text, kind, origin, rationale, sort, accepted_at, accepted_by, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       day_id = excluded.day_id,
       slot = excluded.slot,
       place_id = excluded.place_id,
       text = excluded.text,
       kind = excluded.kind,
       origin = excluded.origin,
       rationale = excluded.rationale,
       sort = excluded.sort,
       accepted_at = excluded.accepted_at,
       accepted_by = excluded.accepted_by,
       updated_at = excluded.updated_at,
       deleted_at = excluded.deleted_at
     WHERE excluded.updated_at >= day_items.updated_at`,
    row.id,
    row.trip_id,
    row.day_id,
    row.slot,
    row.place_id,
    row.text,
    row.kind,
    row.origin,
    row.rationale,
    row.sort,
    row.accepted_at,
    row.accepted_by,
    row.updated_at,
    row.deleted_at
  )
}

async function removeLocalDayItem(id: string) {
  const db = await getDb()
  await db.runAsync('DELETE FROM day_items WHERE id = ?', id)
}

/** Scoped to one trip, same reasoning as pullDays. */
export async function pullDayItems(tripId: string): Promise<void> {
  const { data, error } = await supabase
    .from('day_items')
    .select(
      'id, trip_id, day_id, slot, place_id, text, kind, origin, rationale, sort, accepted_at, accepted_by, updated_at, deleted_at'
    )
    .eq('trip_id', tripId)
    .abortSignal(timeoutSignal(QUERY_TIMEOUT_MS))

  if (error) {
    console.warn('pullDayItems failed:', error.message)
    return
  }

  for (const row of data ?? []) {
    await upsertLocalDayItem(row)
  }
  notifyLocalChange()
}

/** Same shape as subscribeDaysRealtime. */
export function subscribeDayItemsRealtime(tripId: string): () => void {
  const channel = supabase
    .channel(`day-items-sync-${tripId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'day_items', filter: `trip_id=eq.${tripId}` },
      async (payload) => {
        if (payload.eventType === 'DELETE') {
          await removeLocalDayItem((payload.old as { id: string }).id)
        } else {
          await upsertLocalDayItem(payload.new as RemoteDayItemRow)
        }
        notifyLocalChange()
      }
    )
    .subscribe()

  return () => {
    supabase.removeChannel(channel)
  }
}
