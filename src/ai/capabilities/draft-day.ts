import { z } from 'zod'

import { getDayItems, getPlaceDayReferences, type DaySlot } from '@/db/queries/day-items'
import { getDays } from '@/db/queries/days'
import { getDestinations } from '@/db/queries/destinations'
import { getPlaces } from '@/db/queries/places'

import { serializeTrip } from '../context'
import type { DraftDayInput } from '../types'

export const DayItemSuggestionSchema = z.object({
  slot: z.enum(['morning', 'afternoon', 'evening', 'transport', 'food']),
  placeId: z.string().nullable(),
  text: z.string().nullable(),
  rationale: z.string(),
})

export const DraftDayOutputSchema = z.object({
  items: z.array(DayItemSuggestionSchema),
})

export type DayItemSuggestion = z.infer<typeof DayItemSuggestionSchema>

export const DRAFT_DAY_SYSTEM_PROMPT = `You are helping a traveller plan a single day of their trip. You'll get the trip's full context (destinations, places, how the other days are already planned), then a specific day to draft: what's already on it, and which of the trip's places for that destination haven't been scheduled anywhere yet.

Build a sensible plan for the slots that make sense (morning, afternoon, evening, transport, food) without duplicating or conflicting with anything already on the day. Prefer places from the "not yet scheduled" list over inventing new ones -- if you use one, set placeId to its exact id from that list and leave text null. If nothing suitable exists for a slot, either skip the slot entirely or suggest a short generic text item (e.g. "lunch near the hotel", "travel day") with placeId left null -- never invent a placeId that wasn't given to you. Suggest at most one item per slot. Not every slot needs filling -- a quiet day, or a day with only two or three things on it, is a fine outcome if that's what actually fits. If the day already has an assigned destination, only suggest places in that destination.

Each suggestion needs a slot, a rationale (a short, specific reason it fits here -- not generic filler like "a nice activity"), and exactly one of placeId or text set (leave the other null).`

type ExistingDayItem = { slot: DaySlot; label: string }
type UnscheduledPlace = { id: string; name: string; category: string }

function buildDraftDayUserMessage(input: {
  date: string
  destinationName: string | null
  headline: string | null
  existing: ExistingDayItem[]
  unscheduledPlaces: UnscheduledPlace[]
  constraints: string
}): string {
  const lines: string[] = []
  lines.push(`Draft a plan for ${input.date}${input.destinationName ? ` in ${input.destinationName}` : ''}.`)
  if (input.headline) lines.push(`Day theme/notes: ${input.headline}`)

  lines.push('')
  if (input.existing.length > 0) {
    lines.push('Already scheduled on this day (do not duplicate or remove):')
    for (const item of input.existing) lines.push(`- ${item.slot}: ${item.label}`)
  } else {
    lines.push('Nothing is scheduled on this day yet.')
  }

  lines.push('')
  if (input.unscheduledPlaces.length > 0) {
    lines.push("Places on this trip not yet scheduled anywhere (prefer these; use the id exactly as shown for placeId):")
    for (const place of input.unscheduledPlaces) lines.push(`- ${place.id}: ${place.name} [${place.category}]`)
  } else {
    lines.push(
      'No unscheduled places are available for this destination -- use short text suggestions instead of inventing a specific place.'
    )
  }

  if (input.constraints.trim()) {
    lines.push('')
    lines.push(`Traveller's constraints: ${input.constraints.trim()}`)
  }

  lines.push('')
  lines.push(
    'Return an items array. Each item needs a slot, either a placeId from the list above or free text (not both), and a short rationale for why it fits there.'
  )
  return lines.join('\n')
}

/**
 * Gathers everything draftDay needs and hands back the two message halves
 * every provider's structured-request wrapper expects: cachedContext (the
 * stable, cacheable trip serialization, unchanged from auditTrip) and
 * userMessage (this specific day's volatile ask, built fresh every call --
 * it's where real place ids get exposed, since serializeTrip deliberately
 * never includes them).
 */
export async function buildDraftDayRequest(
  input: DraftDayInput
): Promise<{ cachedContext: string; userMessage: string; allowedPlaceIds: Set<string> }> {
  const [cachedContext, days, destinations, places, items, placeDayRefs] = await Promise.all([
    serializeTrip({ tripId: input.tripId }),
    getDays(input.tripId),
    getDestinations(input.tripId),
    getPlaces(input.tripId),
    getDayItems(input.dayId),
    getPlaceDayReferences(input.tripId),
  ])

  const day = days.find((d) => d.id === input.dayId)
  const destination = day?.destination_id ? (destinations.find((d) => d.id === day.destination_id) ?? null) : null
  const scheduledPlaceIds = new Set(placeDayRefs.map((r) => r.place_id))
  const placesById = new Map(places.map((p) => [p.id, p]))

  const existing: ExistingDayItem[] = items
    .filter((item) => item.kind === 'plan' && (item.text || item.place_id))
    .map((item) => ({
      slot: item.slot,
      label: item.place_id ? (placesById.get(item.place_id)?.name ?? 'Unknown place') : (item.text ?? ''),
    }))

  const unscheduled = places
    .filter((p) => !scheduledPlaceIds.has(p.id))
    .filter((p) => (destination ? p.destination_id === destination.id : true))

  const userMessage = buildDraftDayUserMessage({
    date: day?.date ?? '',
    destinationName: destination?.name ?? null,
    headline: day?.headline ?? null,
    existing,
    unscheduledPlaces: unscheduled.map((p) => ({ id: p.id, name: p.name, category: p.category })),
    constraints: input.constraints ?? '',
  })

  return { cachedContext, userMessage, allowedPlaceIds: new Set(unscheduled.map((p) => p.id)) }
}

/**
 * Clamps the model's output against reality rather than failing the whole
 * capability over one malformed row: a placeId outside the list it was
 * given gets dropped (never trusted blind), and a suggestion left with
 * neither placeId nor text is silently skipped.
 */
export function sanitizeDraftDaySuggestions(
  items: DayItemSuggestion[],
  allowedPlaceIds: Set<string>
): DayItemSuggestion[] {
  const result: DayItemSuggestion[] = []
  for (const item of items) {
    const placeId = item.placeId && allowedPlaceIds.has(item.placeId) ? item.placeId : null
    const text = placeId ? null : item.text?.trim() || null
    if (!placeId && !text) continue
    result.push({ ...item, placeId, text })
  }
  return result
}
