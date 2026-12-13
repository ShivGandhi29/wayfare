import { v4 as uuid } from 'uuid'

import { getDb } from '../database'
import { enqueueMutation } from '../mutation-queue'
import type { PlaceCategory } from '../queries/places'
import { notifyLocalChange } from '../sync-events'

export type CreatePlaceInput = {
  tripId: string
  destinationId: string
  name: string
  category: PlaceCategory
  note: string
  localName?: string | null
  lat?: number | null
  lng?: number | null
  mapsQuery?: string | null
  bookingHint?: string | null
  externalUrl?: string | null
  createdBy: string
}

/**
 * Same shape as createDestination/createDayItem: write the local mirror
 * immediately, queue the insert for Supabase, never await the network.
 */
export async function createPlace(input: CreatePlaceInput): Promise<string> {
  const db = await getDb()

  const id = uuid()
  const now = new Date().toISOString()
  const localName = input.localName || null
  const lat = input.lat ?? null
  const lng = input.lng ?? null
  const mapsQuery = input.mapsQuery || null
  const bookingHint = input.bookingHint || null
  const externalUrl = input.externalUrl || null

  await db.runAsync(
    `INSERT INTO places (id, trip_id, destination_id, name, local_name, category, note, lat, lng, maps_query, booking_hint, external_url, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    id,
    input.tripId,
    input.destinationId,
    input.name,
    localName,
    input.category,
    input.note || null,
    lat,
    lng,
    mapsQuery,
    bookingHint,
    externalUrl,
    now
  )

  await enqueueMutation('places', 'insert', id, {
    id,
    trip_id: input.tripId,
    destination_id: input.destinationId,
    name: input.name,
    local_name: localName,
    category: input.category,
    note: input.note || null,
    lat,
    lng,
    maps_query: mapsQuery,
    booking_hint: bookingHint,
    external_url: externalUrl,
    created_by: input.createdBy,
  })

  notifyLocalChange()
  return id
}

export async function updatePlaceNote(id: string, note: string): Promise<void> {
  const db = await getDb()
  const now = new Date().toISOString()
  const value = note || null
  await db.runAsync('UPDATE places SET note = ?, updated_at = ? WHERE id = ?', value, now, id)
  await enqueueMutation('places', 'update', id, { note: value })
  notifyLocalChange()
}

export async function deletePlace(id: string): Promise<void> {
  const db = await getDb()
  await db.runAsync('UPDATE places SET deleted_at = ? WHERE id = ?', new Date().toISOString(), id)
  await enqueueMutation('places', 'delete', id, {})
  notifyLocalChange()
}
