# The Claude layer

## What the user signs up for

The app works completely without Claude. Phase 3 of the build plan ships a planner you can use by hand for a whole trip. Claude is an extra that suggests and checks.

To turn it on, the user pastes an Anthropic API key from `console.anthropic.com`. They pay Anthropic directly for what they use. The key never reaches your servers and never reaches Supabase.

Two things to be straight about in the onboarding copy, because getting them wrong is a support problem and a store-review problem:

- A Claude Pro or Max subscription is not an API key and will not work here. There is no consumer sign-in a third-party app can use.
- Requests go from the device to Anthropic. Your trip content is in those requests. Your servers do not see them.

## Provider boundary

Nothing outside `src/ai/` imports the Anthropic SDK or knows Claude exists. The rest of the app talks to one interface.

```ts
export type AiCapability =
  | 'auditTrip' | 'draftDay' | 'parseBooking'
  | 'enrichPlace' | 'draftChecklist' | 'askTrip'

export interface AiProvider {
  readonly id: 'claude' | 'none'
  readonly available: boolean
  supports(c: AiCapability): boolean

  auditTrip(ctx: TripContext): Promise<TripFlag[]>
  draftDay(input: DraftDayInput): Promise<DayItemDraft[]>
  parseBooking(input: { text?: string; image?: ImageRef }): Promise<BookingDraft>
  enrichPlace(input: { name: string; destination: string }): Promise<PlaceDraft>
  draftChecklist(ctx: TripContext): Promise<ChecklistDraft[]>
  askTrip(input: { question: string; ctx: TripContext }, onDelta: (s: string) => void): Promise<string>
}
```

`NullProvider` reports `available: false` and throws `AiUnavailableError` from every method. The UI checks `available` and renders no AI affordances at all when it is false. No greyed-out buttons advertising a feature the user cannot reach.

## Nothing writes directly

Every capability returns a draft. Drafts land in the review queue:

- `draftDay` writes `day_items` with `kind = 'suggestion'`, `origin = 'ai'`, and a `rationale`
- `auditTrip` writes `flags`
- `parseBooking`, `enrichPlace` and `draftChecklist` return objects the user confirms in a form before any insert

Suggestions render in teal. Flags render as a banner on the day they concern plus a row in the review list. Accepting a suggestion sets `kind = 'plan'`, `accepted_at` and `accepted_by`. Dismissing soft-deletes it.

This is the single most important rule in the AI layer. The model is least reliable exactly where a wrong edit hurts most: travel times between two places, whether a museum shuts on Tuesdays, when a train booking window opens. A suggestion the user rejects costs nothing. A silent edit that moves dinner to a restaurant closed that night ruins an evening abroad.

## Request shape

Defaults, to confirm against the current SDK docs when phase 5 starts:

```ts
const client = new Anthropic({
  apiKey,
  // Required for direct browser calls on the web build.
  dangerouslyAllowBrowser: Platform.OS === 'web',
})

const res = await client.messages.parse({
  model: 'claude-opus-5',
  max_tokens: 16000,
  thinking: { type: 'adaptive' },
  output_config: { effort: 'high', format: /* JSON schema for the capability */ },
  betas: ['server-side-fallback-2026-07-01'],
  fallbacks: 'default',
  system: [
    { type: 'text', text: SYSTEM_PROMPTS.auditTrip },
    { type: 'text', text: serializeTrip(ctx), cache_control: { type: 'ephemeral' } },
  ],
  messages: [{ role: 'user', content: question }],
})
```

Notes on each piece:

- **Model.** `claude-opus-5` by default. Expose a setting, because the user is paying. Do not quietly downgrade on their behalf
- **Thinking.** Adaptive. Opus 5 runs it by default; set it anyway so the intent is in the code
- **Structured outputs.** Every capability that writes to the database gets a JSON schema, and the parsed result is validated against the matching Zod schema before it reaches the queue. A schema mismatch is an error the user sees, not a half-written row
- **Refusal fallbacks.** On by default per Anthropic's guidance for Opus 5. Handle `stop_reason === 'refusal'` before reading content
- **Caching.** The serialized trip sits behind a cache breakpoint, with the volatile question after it. The serializer has to be byte-stable: sorted keys, no timestamps, no run IDs. Verify with `usage.cache_read_input_tokens` on the second call. If it reads zero, something in the prefix is moving
- **Streaming.** `askTrip` streams. Anything with a large `max_tokens` streams
- **Web search.** `enrichPlace` and the booking-window half of `auditTrip` use the server-side web search tool rather than recalled facts. Opening hours and booking windows change, and a confidently wrong answer about either is worse than no answer

## Trip serializer

`src/ai/context.ts` turns a trip into a compact, stable text block. It is the single most performance-sensitive piece of the AI layer, because it is the cached prefix on every call.

Requirements:

- Deterministic ordering everywhere. Sort by date, then slot, then `sort` key
- No `now()`, no run IDs, no anything that changes between two calls on an unchanged trip
- Omit soft-deleted rows
- Include coordinates when present, because travel-time reasoning is useless without them
- Include each place's local-language name. It materially improves results for non-English destinations
- Cap length, and when a trip is too big, send the days in question plus a summary of the rest rather than truncating mid-structure

## Capabilities in build order

**1. Trip audit.** The highest-value feature. Looks for: the same place scheduled twice, items on a day the traveller is in a different city, legs that do not fit in the time available, places closed on that weekday, booking windows about to pass, dates typed wrong by a year, and travel times that assume the wrong hotel. The source artifact's "What I changed or noticed" section is a worked example of what good output looks like, including admitting when it could not verify a place name.

**2. Draft a day.** Takes a destination, a date, the places not yet scheduled, and any constraints (a late night before, a flight to catch). Returns morning, afternoon and evening items. Honours what is already on the day instead of replacing it.

**3. Paste a booking.** Text or photograph in, one `bookings` row out. Multimodal, so a picture of a boarding pass works. Always a confirmation form, never a direct insert, because a misread flight number is expensive.

**4. Enrich a place.** Local-language name, category, rough opening hours, how far ahead to book, a one-line note. Web search backed. Returns a confidence signal and says when it could not verify the place at all.

**5. Draft the checklist.** Builds the pre-trip booking list from the destinations, dates and existing bookings, with deadlines. Booking windows come from web search, not memory.

**6. Ask the trip.** Streamed answers over the trip context. "What do I need to book this week?" "Which day is lightest if I want to add a cooking class?"

## Cost and transparency

Nothing Claude-related is stored in Supabase — see `docs/supabase-plan.md`. Usage tracking is device-local only: a small local log (AsyncStorage, or a local-only table PowerSync never syncs) records capability, model, token counts from `response.usage`, and an estimated cost per call, built entirely on-device. Settings reads that local log to show the running total for the month and a per-capability breakdown.

The user is paying, so show them the bill. It also makes the caching work visible: once the prefix is cached, the audit gets much cheaper to re-run, and they should be able to see that. The trade-off is that this resets on a new device or a cleared app — accepted deliberately in exchange for not holding a cross-device record of someone's AI usage habits server-side.

## Key storage

| Platform | Storage | Notes |
| --- | --- | --- |
| iOS | `expo-secure-store`, Keychain | Default |
| Android | `expo-secure-store`, Keystore | Default |
| Web | In-memory for the session | `expo-secure-store` has no web implementation |

Web gets an explicit "remember this key on this device" opt-in that states it will be stored in browser storage and what that exposes. Default off. Do not quietly fall back to `localStorage`.

On paste, verify the key with a `models.list()` call before saving. Show which models it can reach. A key that fails verification never gets stored.

## Errors

- `stop_reason === 'refusal'`: check it before reading content, and surface the category rather than a generic failure
- Rate limits and 5xx: the SDK retries. Surface the delay rather than a spinner that never ends
- No network: the provider reports unavailable, every AI entry point hides, the planner keeps working
- Schema validation failure: show it, log it to the local usage log with `status = 'error'`, write nothing to Supabase
