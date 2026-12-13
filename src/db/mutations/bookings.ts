import { v4 as uuid } from 'uuid'

import { getDb } from '../database'
import { enqueueMutation } from '../mutation-queue'
import type { BookingKind } from '../queries/bookings'
import { notifyLocalChange } from '../sync-events'

export type CreateBookingInput = {
  tripId: string
  kind: BookingKind
  title: string
  operator?: string | null
  reference?: string | null
  startsAt?: string | null
  endsAt?: string | null
  fromLabel?: string | null
  toLabel?: string | null
  placeId?: string | null
  costCents?: number | null
  currency?: string | null
  note?: string | null
  createdBy: string
}

/**
 * Same shape as createChecklistItem: write the local mirror immediately,
 * queue the insert for Supabase, never await the network. No sort column --
 * bookings order by starts_at within each kind group instead (see
 * bookings.tsx), same reasoning as places having no sort column.
 */
export async function createBooking(input: CreateBookingInput): Promise<string> {
  const db = await getDb()

  const id = uuid()
  const now = new Date().toISOString()
  const operator = input.operator || null
  const reference = input.reference || null
  const startsAt = input.startsAt || null
  const endsAt = input.endsAt || null
  const fromLabel = input.fromLabel || null
  const toLabel = input.toLabel || null
  const placeId = input.placeId || null
  const costCents = input.costCents ?? null
  const currency = input.currency || null
  const note = input.note || null

  await db.runAsync(
    `INSERT INTO bookings (id, trip_id, kind, title, operator, reference, starts_at, ends_at, from_label, to_label, place_id, cost_cents, currency, note, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    id,
    input.tripId,
    input.kind,
    input.title,
    operator,
    reference,
    startsAt,
    endsAt,
    fromLabel,
    toLabel,
    placeId,
    costCents,
    currency,
    note,
    now
  )

  await enqueueMutation('bookings', 'insert', id, {
    id,
    trip_id: input.tripId,
    kind: input.kind,
    title: input.title,
    operator,
    reference,
    starts_at: startsAt,
    ends_at: endsAt,
    from_label: fromLabel,
    to_label: toLabel,
    place_id: placeId,
    cost_cents: costCents,
    currency,
    note,
    created_by: input.createdBy,
  })

  notifyLocalChange()
  return id
}

export async function deleteBooking(id: string): Promise<void> {
  const db = await getDb()
  await db.runAsync('UPDATE bookings SET deleted_at = ? WHERE id = ?', new Date().toISOString(), id)
  await enqueueMutation('bookings', 'delete', id, {})
  notifyLocalChange()
}
