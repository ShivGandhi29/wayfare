import { z } from 'zod'

import { createDay, updateDayDestination, updateDayShortLabel } from '@/db/mutations/days'
import { createDayItem } from '@/db/mutations/day-items'
import { createDestination } from '@/db/mutations/destinations'
import { createPlace } from '@/db/mutations/places'
import { createTrip } from '@/db/mutations/trips'
import { enumerateDates } from '@/lib/dates'

const PLACE_CATEGORIES = ['stay', 'sight', 'food', 'night', 'daytrip', 'transit', 'shop', 'other', 'tech'] as const
const DAY_SLOTS = ['morning', 'afternoon', 'evening', 'transport', 'food'] as const

export const GeneratedPlaceSchema = z.object({
  name: z.string(),
  destinationName: z.string(),
  category: z.enum(PLACE_CATEGORIES),
  note: z.string(),
  lat: z.number(),
  lng: z.number(),
})

export const GeneratedDayItemSchema = z.object({
  slot: z.enum(DAY_SLOTS),
  placeName: z.string().nullable(),
  text: z.string().nullable(),
})

export const GeneratedDaySchema = z.object({
  date: z.string(),
  destinationName: z.string().nullable(),
  shortLabel: z.string().nullable(),
  items: z.array(GeneratedDayItemSchema),
})

export const GenerateTripOutputSchema = z.object({
  title: z.string(),
  subtitle: z.string().nullable(),
  startDate: z.string(),
  endDate: z.string(),
  destinations: z.array(z.string()),
  days: z.array(GeneratedDaySchema),
  places: z.array(GeneratedPlaceSchema),
})

export type GeneratedTrip = z.infer<typeof GenerateTripOutputSchema>

/**
 * No ids anywhere in this schema -- the model is building a trip from
 * nothing, so there's nothing yet to reference by id. destinationName and
 * placeName are plain strings the model invents and then reuses
 * consistently across destinations/places/days; materializeGeneratedTrip
 * below resolves those names to real rows (and real ids) once, after the
 * whole structure validates.
 */
export const GENERATE_TRIP_SYSTEM_PROMPT = `You are building a complete trip itinerary from a traveller's free-text description. Invent a sensible, realistic plan -- real-sounding destinations and places that fit the description, not placeholders.

Work out concrete dates from today's date (given in the user message) and whatever the traveller said about timing and length. If they didn't give a length, default to around a week. Keep the trip to a reasonable length (a few days to a few weeks) unless the traveller clearly asked for something longer or shorter.

Return:
- title: a short, specific trip title (not just the destination name)
- subtitle: one sentence describing the trip, or null
- startDate / endDate: YYYY-MM-DD
- destinations: the places visited, in the order visited (a single-destination trip still needs exactly one entry)
- places: specific sights, restaurants, hotels, etc. worth naming -- each with the destinationName it belongs to (must match one of the destinations list), a category, a short note, and lat/lng coordinates. Every place needs real-world coordinates (decimal degrees) placing it in the right spot within its destination -- your best real-world estimate for an actual, findable place, not the destination's center point and never omitted. Don't invent more than you'll actually use in days.
- days: one entry per day worth describing. You don't need to cover every single date -- a long trip's quieter days can be left out entirely and will still exist as blank days. For a day you do include: its date, which destination it's in (null if travelling/unclear), an optional short label (e.g. "Arrive", "Fly home"), and its items. Each item needs a slot (morning/afternoon/evening/transport/food), and either a placeName matching one of the places list exactly, or free text for something not worth a full place entry -- never both, never neither.`

/**
 * There's no trip to serialize yet (unlike every other capability's
 * cachedContext), so this just carries today's date -- still non-empty,
 * since providers reject an empty cached text block outright.
 */
export function buildGenerateTripContext(today: string): string {
  return `Today's date is ${today}.`
}

export function buildGenerateTripUserMessage(description: string): string {
  return `The traveller described the trip they want like this:\n${description.trim()}`
}

/** A generated range longer than this is almost certainly a model mistake, not a real ask -- clamp rather than create months of blank days. */
const MAX_TRIP_DAYS = 60

/**
 * Turns a validated GeneratedTrip into real rows, via the same mutation
 * functions any screen would call -- this capability is the one deliberate
 * exception to "nothing writes directly" (docs/ai-layer.md): the user asked
 * for a fully populated trip, not a review-queue draft, so there's no
 * confirm-then-accept step here.
 *
 * Every date in [startDate, endDate] gets a day row first (even ones the
 * model left out of `days`), then each described day is updated in place --
 * this guarantees full range coverage without the model needing to be
 * exhaustive, and sidesteps createDay's duplicate-date check entirely.
 */
export async function materializeGeneratedTrip(ownerId: string, data: GeneratedTrip): Promise<string> {
  let startDate = data.startDate
  let endDate = data.endDate < data.startDate ? data.startDate : data.endDate

  const allDates = enumerateDates(startDate, endDate)
  if (allDates.length > MAX_TRIP_DAYS) {
    endDate = allDates[MAX_TRIP_DAYS - 1]
  }

  const tripId = await createTrip({ title: data.title, startDate, endDate, ownerId })

  const destinationNames = new Set(data.destinations)
  for (const place of data.places) destinationNames.add(place.destinationName)
  for (const day of data.days) if (day.destinationName) destinationNames.add(day.destinationName)

  const destinationIdByName = new Map<string, string>()
  for (const name of destinationNames) {
    destinationIdByName.set(name, await createDestination({ tripId, name, createdBy: ownerId }))
  }

  // Last write wins on a duplicate place name -- acceptable for a freshly
  // generated trip, where the model has no reason to reuse a name on purpose.
  const placeIdByName = new Map<string, string>()
  for (const place of data.places) {
    const destinationId = destinationIdByName.get(place.destinationName)
    if (!destinationId) continue
    const placeId = await createPlace({
      tripId,
      destinationId,
      name: place.name,
      category: place.category,
      note: place.note,
      lat: place.lat,
      lng: place.lng,
      createdBy: ownerId,
    })
    placeIdByName.set(place.name, placeId)
  }

  const dayIdByDate = new Map<string, string>()
  for (const date of enumerateDates(startDate, endDate)) {
    dayIdByDate.set(date, await createDay({ tripId, date, destinationId: null, createdBy: ownerId }))
  }

  for (const day of data.days) {
    const dayId = dayIdByDate.get(day.date)
    if (!dayId) continue

    const destinationId = day.destinationName ? (destinationIdByName.get(day.destinationName) ?? null) : null
    if (destinationId) await updateDayDestination(dayId, destinationId)
    if (day.shortLabel) await updateDayShortLabel(dayId, day.shortLabel)

    for (const item of day.items) {
      const placeId = item.placeName ? (placeIdByName.get(item.placeName) ?? null) : null
      const text = placeId ? null : item.text?.trim() || null
      if (!placeId && !text) continue
      await createDayItem({ tripId, dayId, slot: item.slot, placeId, text, createdBy: ownerId })
    }
  }

  return tripId
}
