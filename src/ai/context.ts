import { getDayItems, type DaySlot } from '@/db/queries/day-items'
import { getDays } from '@/db/queries/days'
import { getDestinations } from '@/db/queries/destinations'
import { getPlaces, type LocalPlaceRow } from '@/db/queries/places'
import { getTrip } from '@/db/queries/trips'

import type { TripContext } from './types'

// Same fixed order as the day detail screen (trip/[id]/day/[dayId].tsx) --
// not the DB's own sort column, which doesn't exist on day_items across
// slots, only within one.
const SLOT_ORDER: DaySlot[] = ['morning', 'afternoon', 'evening', 'transport', 'food']

/**
 * Turns a trip into a compact, deterministic text block for the model's
 * system prompt -- the single most cache-sensitive piece of the AI layer
 * (docs/ai-layer.md). Byte-for-byte stable across calls on an unchanged
 * trip is the whole point: no now(), no run IDs, no object-key order that
 * could vary, every list sorted the same way every time. getDays/getDayItems/
 * getDestinations/getPlaces already filter out soft-deleted rows, so there's
 * nothing extra to omit here.
 */
export async function serializeTrip(ctx: TripContext): Promise<string> {
  const [trip, destinations, days, places] = await Promise.all([
    getTrip(ctx.tripId),
    getDestinations(ctx.tripId),
    getDays(ctx.tripId),
    getPlaces(ctx.tripId),
  ])

  if (!trip) return ''

  const destinationsById = new Map(destinations.map((d) => [d.id, d]))
  const placesById = new Map(places.map((p) => [p.id, p]))

  const lines: string[] = []
  lines.push(`Trip: ${trip.title} (${trip.start_date} to ${trip.end_date})`)

  lines.push('')
  lines.push('Destinations:')
  for (const destination of destinations) {
    lines.push(`- ${destination.name}${destination.local_name ? ` (${destination.local_name})` : ''}`)
  }

  lines.push('')
  lines.push('Places:')
  for (const place of places) {
    lines.push(`- ${describePlace(place)}`)
  }

  lines.push('')
  lines.push('Days:')
  for (const day of days) {
    const destinationName = day.destination_id ? (destinationsById.get(day.destination_id)?.name ?? null) : null
    const header = [day.date, destinationName, day.headline].filter(Boolean).join(' — ')
    lines.push(`${header}:`)

    // getDayItems is per-day, not a trip-wide read -- see
    // getPlaceDayReferences's own comment for when that tradeoff flips; a
    // trip's day count stays small enough that it doesn't here.
    const items = await getDayItems(day.id)
    const itemsBySlot = new Map<DaySlot, typeof items>()
    for (const item of items) {
      const forSlot = itemsBySlot.get(item.slot) ?? []
      forSlot.push(item)
      itemsBySlot.set(item.slot, forSlot)
    }

    for (const slot of SLOT_ORDER) {
      const slotItems = (itemsBySlot.get(slot) ?? []).slice().sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0))
      for (const item of slotItems) {
        const place = item.place_id ? placesById.get(item.place_id) : null
        const label = place ? place.name : item.text
        if (label) lines.push(`  ${slot}: ${label}`)
      }
    }
  }

  return lines.join('\n')
}

function describePlace(place: LocalPlaceRow): string {
  const parts = [place.name]
  if (place.local_name) parts.push(`(${place.local_name})`)
  parts.push(`[${place.category}]`)
  if (place.lat !== null && place.lng !== null) parts.push(`@ ${place.lat},${place.lng}`)
  return parts.join(' ')
}
