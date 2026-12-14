import { supabase } from '@/lib/supabase'
import { timeoutSignal } from '@/lib/timeout-signal'

import { getDb } from './database'
import { notifyLocalChange } from './sync-events'

const QUERY_TIMEOUT_MS = 10000

type RemoteTripRow = {
  id: string
  title: string
  subtitle: string | null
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
    `INSERT INTO trips (id, title, subtitle, start_date, end_date, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title,
       subtitle = excluded.subtitle,
       start_date = excluded.start_date,
       end_date = excluded.end_date,
       updated_at = excluded.updated_at,
       deleted_at = excluded.deleted_at
     WHERE excluded.updated_at >= trips.updated_at`,
    row.id,
    row.title,
    row.subtitle,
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
    .select('id, title, subtitle, start_date, end_date, updated_at, deleted_at')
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
  parent_id: string | null
  name: string
  local_name: string | null
  accent: string
  country_code: string | null
  sort: string
  updated_at: string
  deleted_at: string | null
}

async function upsertLocalDestination(row: RemoteDestinationRow) {
  const db = await getDb()
  await db.runAsync(
    `INSERT INTO destinations (id, trip_id, parent_id, name, local_name, accent, country_code, sort, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       parent_id = excluded.parent_id,
       name = excluded.name,
       local_name = excluded.local_name,
       accent = excluded.accent,
       country_code = excluded.country_code,
       sort = excluded.sort,
       updated_at = excluded.updated_at,
       deleted_at = excluded.deleted_at
     WHERE excluded.updated_at >= destinations.updated_at`,
    row.id,
    row.trip_id,
    row.parent_id,
    row.name,
    row.local_name,
    row.accent,
    row.country_code,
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
    .select('id, trip_id, parent_id, name, local_name, accent, country_code, sort, updated_at, deleted_at')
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

type RemotePlaceRow = {
  id: string
  trip_id: string
  destination_id: string | null
  name: string
  local_name: string | null
  category: string
  note: string | null
  lat: number | null
  lng: number | null
  maps_query: string | null
  booking_hint: string | null
  external_url: string | null
  updated_at: string
  deleted_at: string | null
}

/** Same last-write-wins shape as upsertLocalDay/upsertLocalDayItem. No (trip_id, X) uniqueness to guard against here -- id is the only key. */
async function upsertLocalPlace(row: RemotePlaceRow) {
  const db = await getDb()
  await db.runAsync(
    `INSERT INTO places (id, trip_id, destination_id, name, local_name, category, note, lat, lng, maps_query, booking_hint, external_url, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       destination_id = excluded.destination_id,
       name = excluded.name,
       local_name = excluded.local_name,
       category = excluded.category,
       note = excluded.note,
       lat = excluded.lat,
       lng = excluded.lng,
       maps_query = excluded.maps_query,
       booking_hint = excluded.booking_hint,
       external_url = excluded.external_url,
       updated_at = excluded.updated_at,
       deleted_at = excluded.deleted_at
     WHERE excluded.updated_at >= places.updated_at`,
    row.id,
    row.trip_id,
    row.destination_id,
    row.name,
    row.local_name,
    row.category,
    row.note,
    row.lat,
    row.lng,
    row.maps_query,
    row.booking_hint,
    row.external_url,
    row.updated_at,
    row.deleted_at
  )
}

async function removeLocalPlace(id: string) {
  const db = await getDb()
  await db.runAsync('DELETE FROM places WHERE id = ?', id)
}

/** Scoped to one trip, same reasoning as pullDays. */
export async function pullPlaces(tripId: string): Promise<void> {
  const { data, error } = await supabase
    .from('places')
    .select(
      'id, trip_id, destination_id, name, local_name, category, note, lat, lng, maps_query, booking_hint, external_url, updated_at, deleted_at'
    )
    .eq('trip_id', tripId)
    .abortSignal(timeoutSignal(QUERY_TIMEOUT_MS))

  if (error) {
    console.warn('pullPlaces failed:', error.message)
    return
  }

  for (const row of data ?? []) {
    await upsertLocalPlace(row)
  }
  notifyLocalChange()
}

/** Same shape as subscribeDaysRealtime. */
export function subscribePlacesRealtime(tripId: string): () => void {
  const channel = supabase
    .channel(`places-sync-${tripId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'places', filter: `trip_id=eq.${tripId}` },
      async (payload) => {
        if (payload.eventType === 'DELETE') {
          await removeLocalPlace((payload.old as { id: string }).id)
        } else {
          await upsertLocalPlace(payload.new as RemotePlaceRow)
        }
        notifyLocalChange()
      }
    )
    .subscribe()

  return () => {
    supabase.removeChannel(channel)
  }
}

type RemoteChecklistItemRow = {
  id: string
  trip_id: string
  title: string
  due_label: string | null
  due_at: string | null
  note: string | null
  place_id: string | null
  external_url: string | null
  done_at: string | null
  sort: string
  updated_at: string
  deleted_at: string | null
}

/** Same last-write-wins shape as upsertLocalPlace. */
async function upsertLocalChecklistItem(row: RemoteChecklistItemRow) {
  const db = await getDb()
  await db.runAsync(
    `INSERT INTO checklist_items (id, trip_id, title, due_label, due_at, note, place_id, external_url, done_at, sort, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title,
       due_label = excluded.due_label,
       due_at = excluded.due_at,
       note = excluded.note,
       place_id = excluded.place_id,
       external_url = excluded.external_url,
       done_at = excluded.done_at,
       sort = excluded.sort,
       updated_at = excluded.updated_at,
       deleted_at = excluded.deleted_at
     WHERE excluded.updated_at >= checklist_items.updated_at`,
    row.id,
    row.trip_id,
    row.title,
    row.due_label,
    row.due_at,
    row.note,
    row.place_id,
    row.external_url,
    row.done_at,
    row.sort,
    row.updated_at,
    row.deleted_at
  )
}

async function removeLocalChecklistItem(id: string) {
  const db = await getDb()
  await db.runAsync('DELETE FROM checklist_items WHERE id = ?', id)
}

/** Scoped to one trip, same reasoning as pullPlaces. */
export async function pullChecklistItems(tripId: string): Promise<void> {
  const { data, error } = await supabase
    .from('checklist_items')
    .select('id, trip_id, title, due_label, due_at, note, place_id, external_url, done_at, sort, updated_at, deleted_at')
    .eq('trip_id', tripId)
    .abortSignal(timeoutSignal(QUERY_TIMEOUT_MS))

  if (error) {
    console.warn('pullChecklistItems failed:', error.message)
    return
  }

  for (const row of data ?? []) {
    await upsertLocalChecklistItem(row)
  }
  notifyLocalChange()
}

/** Same shape as subscribePlacesRealtime. */
export function subscribeChecklistItemsRealtime(tripId: string): () => void {
  const channel = supabase
    .channel(`checklist-items-sync-${tripId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'checklist_items', filter: `trip_id=eq.${tripId}` },
      async (payload) => {
        if (payload.eventType === 'DELETE') {
          await removeLocalChecklistItem((payload.old as { id: string }).id)
        } else {
          await upsertLocalChecklistItem(payload.new as RemoteChecklistItemRow)
        }
        notifyLocalChange()
      }
    )
    .subscribe()

  return () => {
    supabase.removeChannel(channel)
  }
}

type RemoteIdeaRow = {
  id: string
  trip_id: string
  title: string
  note: string | null
  place_id: string | null
  sort: string
  updated_at: string
  deleted_at: string | null
}

/** Same last-write-wins shape as upsertLocalPlace. */
async function upsertLocalIdea(row: RemoteIdeaRow) {
  const db = await getDb()
  await db.runAsync(
    `INSERT INTO ideas (id, trip_id, title, note, place_id, sort, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title,
       note = excluded.note,
       place_id = excluded.place_id,
       sort = excluded.sort,
       updated_at = excluded.updated_at,
       deleted_at = excluded.deleted_at
     WHERE excluded.updated_at >= ideas.updated_at`,
    row.id,
    row.trip_id,
    row.title,
    row.note,
    row.place_id,
    row.sort,
    row.updated_at,
    row.deleted_at
  )
}

async function removeLocalIdea(id: string) {
  const db = await getDb()
  await db.runAsync('DELETE FROM ideas WHERE id = ?', id)
}

/** Scoped to one trip, same reasoning as pullPlaces. */
export async function pullIdeas(tripId: string): Promise<void> {
  const { data, error } = await supabase
    .from('ideas')
    .select('id, trip_id, title, note, place_id, sort, updated_at, deleted_at')
    .eq('trip_id', tripId)
    .abortSignal(timeoutSignal(QUERY_TIMEOUT_MS))

  if (error) {
    console.warn('pullIdeas failed:', error.message)
    return
  }

  for (const row of data ?? []) {
    await upsertLocalIdea(row)
  }
  notifyLocalChange()
}

/** Same shape as subscribePlacesRealtime. */
export function subscribeIdeasRealtime(tripId: string): () => void {
  const channel = supabase
    .channel(`ideas-sync-${tripId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'ideas', filter: `trip_id=eq.${tripId}` },
      async (payload) => {
        if (payload.eventType === 'DELETE') {
          await removeLocalIdea((payload.old as { id: string }).id)
        } else {
          await upsertLocalIdea(payload.new as RemoteIdeaRow)
        }
        notifyLocalChange()
      }
    )
    .subscribe()

  return () => {
    supabase.removeChannel(channel)
  }
}

type RemoteBookingRow = {
  id: string
  trip_id: string
  kind: string
  title: string
  operator: string | null
  reference: string | null
  starts_at: string | null
  ends_at: string | null
  from_label: string | null
  to_label: string | null
  place_id: string | null
  cost_cents: number | null
  currency: string | null
  note: string | null
  updated_at: string
  deleted_at: string | null
}

/** Same last-write-wins shape as upsertLocalPlace. */
async function upsertLocalBooking(row: RemoteBookingRow) {
  const db = await getDb()
  await db.runAsync(
    `INSERT INTO bookings (id, trip_id, kind, title, operator, reference, starts_at, ends_at, from_label, to_label, place_id, cost_cents, currency, note, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       kind = excluded.kind,
       title = excluded.title,
       operator = excluded.operator,
       reference = excluded.reference,
       starts_at = excluded.starts_at,
       ends_at = excluded.ends_at,
       from_label = excluded.from_label,
       to_label = excluded.to_label,
       place_id = excluded.place_id,
       cost_cents = excluded.cost_cents,
       currency = excluded.currency,
       note = excluded.note,
       updated_at = excluded.updated_at,
       deleted_at = excluded.deleted_at
     WHERE excluded.updated_at >= bookings.updated_at`,
    row.id,
    row.trip_id,
    row.kind,
    row.title,
    row.operator,
    row.reference,
    row.starts_at,
    row.ends_at,
    row.from_label,
    row.to_label,
    row.place_id,
    row.cost_cents,
    row.currency,
    row.note,
    row.updated_at,
    row.deleted_at
  )
}

async function removeLocalBooking(id: string) {
  const db = await getDb()
  await db.runAsync('DELETE FROM bookings WHERE id = ?', id)
}

/** Scoped to one trip, same reasoning as pullPlaces. */
export async function pullBookings(tripId: string): Promise<void> {
  const { data, error } = await supabase
    .from('bookings')
    .select(
      'id, trip_id, kind, title, operator, reference, starts_at, ends_at, from_label, to_label, place_id, cost_cents, currency, note, updated_at, deleted_at'
    )
    .eq('trip_id', tripId)
    .abortSignal(timeoutSignal(QUERY_TIMEOUT_MS))

  if (error) {
    console.warn('pullBookings failed:', error.message)
    return
  }

  for (const row of data ?? []) {
    await upsertLocalBooking(row)
  }
  notifyLocalChange()
}

/** Same shape as subscribePlacesRealtime. */
export function subscribeBookingsRealtime(tripId: string): () => void {
  const channel = supabase
    .channel(`bookings-sync-${tripId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'bookings', filter: `trip_id=eq.${tripId}` },
      async (payload) => {
        if (payload.eventType === 'DELETE') {
          await removeLocalBooking((payload.old as { id: string }).id)
        } else {
          await upsertLocalBooking(payload.new as RemoteBookingRow)
        }
        notifyLocalChange()
      }
    )
    .subscribe()

  return () => {
    supabase.removeChannel(channel)
  }
}

type RemoteFlagRow = {
  id: string
  trip_id: string
  subject_type: string
  subject_id: string | null
  severity: string
  title: string
  body: string
  origin: string
  resolved_at: string | null
  resolved_by: string | null
  dismissed_at: string | null
  updated_at: string
  deleted_at: string | null
}

/** Same last-write-wins shape as upsertLocalPlace. */
async function upsertLocalFlag(row: RemoteFlagRow) {
  const db = await getDb()
  await db.runAsync(
    `INSERT INTO flags (id, trip_id, subject_type, subject_id, severity, title, body, origin, resolved_at, resolved_by, dismissed_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       subject_type = excluded.subject_type,
       subject_id = excluded.subject_id,
       severity = excluded.severity,
       title = excluded.title,
       body = excluded.body,
       origin = excluded.origin,
       resolved_at = excluded.resolved_at,
       resolved_by = excluded.resolved_by,
       dismissed_at = excluded.dismissed_at,
       updated_at = excluded.updated_at,
       deleted_at = excluded.deleted_at
     WHERE excluded.updated_at >= flags.updated_at`,
    row.id,
    row.trip_id,
    row.subject_type,
    row.subject_id,
    row.severity,
    row.title,
    row.body,
    row.origin,
    row.resolved_at,
    row.resolved_by,
    row.dismissed_at,
    row.updated_at,
    row.deleted_at
  )
}

async function removeLocalFlag(id: string) {
  const db = await getDb()
  await db.runAsync('DELETE FROM flags WHERE id = ?', id)
}

/** Scoped to one trip, same reasoning as pullPlaces. */
export async function pullFlags(tripId: string): Promise<void> {
  const { data, error } = await supabase
    .from('flags')
    .select(
      'id, trip_id, subject_type, subject_id, severity, title, body, origin, resolved_at, resolved_by, dismissed_at, updated_at, deleted_at'
    )
    .eq('trip_id', tripId)
    .abortSignal(timeoutSignal(QUERY_TIMEOUT_MS))

  if (error) {
    console.warn('pullFlags failed:', error.message)
    return
  }

  for (const row of data ?? []) {
    await upsertLocalFlag(row)
  }
  notifyLocalChange()
}

/** Same shape as subscribePlacesRealtime. */
export function subscribeFlagsRealtime(tripId: string): () => void {
  const channel = supabase
    .channel(`flags-sync-${tripId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'flags', filter: `trip_id=eq.${tripId}` },
      async (payload) => {
        if (payload.eventType === 'DELETE') {
          await removeLocalFlag((payload.old as { id: string }).id)
        } else {
          await upsertLocalFlag(payload.new as RemoteFlagRow)
        }
        notifyLocalChange()
      }
    )
    .subscribe()

  return () => {
    supabase.removeChannel(channel)
  }
}
