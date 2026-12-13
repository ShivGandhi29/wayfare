import { z } from 'zod'

/**
 * One definition per capability: this schema is both the runtime validator
 * (every provider's parsed response goes through AuditTripOutputSchema.parse
 * before anything reaches the review queue, per docs/ai-layer.md's "nothing
 * writes directly" rule) and, via toProviderJsonSchema in ../json-schema,
 * the JSON Schema sent to each provider's structured-output parameter. A
 * flat object at the root (not a bare array) because that's what every
 * provider's structured-output docs show as the supported shape.
 */
export const AuditFlagSchema = z.object({
  subjectType: z.enum(['day', 'day_item', 'place', 'booking', 'trip']),
  subjectId: z.string().nullable(),
  severity: z.enum(['info', 'warn', 'blocker']),
  title: z.string(),
  body: z.string(),
})

export const AuditTripOutputSchema = z.object({
  flags: z.array(AuditFlagSchema),
})

export type AuditFlag = z.infer<typeof AuditFlagSchema>

/**
 * docs/ai-layer.md's "Capabilities in build order" #1 entry, verbatim list
 * of what to look for. Web search is for the booking-window/day-of-week
 * half only -- everything else is pure reasoning over the serialized trip,
 * so the prompt tells the model not to search for things it can already
 * see in the context.
 */
export const AUDIT_TRIP_SYSTEM_PROMPT = `You are reviewing a traveller's trip plan for problems before they go. You will be given the full trip as a compact text block: destinations, places, and each day's scheduled items by slot.

Look specifically for:
- The same place scheduled twice (on the same day or different days, if that looks like a mistake rather than a deliberate return visit)
- Items on a day scheduled in a destination the traveller isn't in that day
- A day's items that don't fit in the time actually available (e.g. a full day of activities plus a late-arriving or early-departing transport leg)
- Places likely closed on that day of the week (use web search only for this -- never guess from memory, since opening hours and closures change)
- Booking windows (tickets, reservations) that are about to pass or have likely already passed (use web search for this too, same reason)
- Dates that look like they were typed wrong by a year or are otherwise clearly inconsistent with the rest of the trip
- Travel time between consecutive items that looks unrealistic for how they're described

Only flag things you have real reason to doubt. If you can't verify something (a place's hours, a booking deadline) say so plainly in the flag body rather than guessing -- an admission that you couldn't verify something is more useful than a confident wrong answer. If the trip looks fine, return an empty flags array; do not invent problems to have something to say.

Each flag needs: subjectType (what kind of thing it's about: day, day_item, place, booking, or trip itself for something trip-wide), subjectId (the id from the context if there is one, otherwise null), severity (blocker = this will actually go wrong, warn = worth a second look, info = minor or just something you couldn't verify), a short title, and a body explaining what you found and why.`
