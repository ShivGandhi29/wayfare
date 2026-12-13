# The AI layer

## What the user signs up for

The app works completely without AI. Phase 3 of the build plan ships a planner you can use by hand for a whole trip. AI is an extra that suggests and checks.

To turn it on, the user first picks a provider — Claude, OpenAI, or Gemini — then pastes an API key from that provider. They pay that provider directly for what they use. The key never reaches your servers and never reaches Supabase.

Lead with Gemini in the picker as the easy, no-card option: a Google account is all it takes to get a working key, with no billing step in the way. Claude and OpenAI are both there for anyone who already has, or doesn't mind setting up, billing with that provider — offer them as equal, not lesser, choices, just with one extra step before the key works.

Three things to be straight about in the onboarding copy, because getting them wrong is a support problem and a store-review problem:

- A ChatGPT Plus, Claude Pro/Max, or Gemini app subscription is not an API key for any of the three and will not work here. None of the three providers has a consumer sign-in a third-party app can use — the chat product and the developer API are separate products with separate billing, even though the same company runs both.
- Claude and OpenAI require a payment method on file with that provider before a key will successfully make a call. Gemini's free tier does not. Say this plainly before the user starts, not after a confusing failure.
- Requests go straight from the device to whichever provider's key is active. Your trip content is in those requests. Your servers do not see them.

## Getting a key, by provider

This is the actual copy the key-setup screen shows once a provider is picked — short, numbered, and backed by a button that opens the exact right page rather than that provider's homepage. Verify every URL and step against that provider's own current docs before shipping; consoles move (Anthropic's moved from `console.anthropic.com` to `platform.claude.com` between this doc being written and now, which is exactly the kind of drift to expect again).

**Gemini (the free option):**

1. Open [aistudio.google.com/apikey](https://aistudio.google.com/apikey) — this button does it for you.
2. Sign in with your Google account.
3. Accept the terms if asked. Google creates a project and a key for you automatically.
4. Copy the key and paste it back here.

No card, no billing step.

**Claude:**

1. Open [platform.claude.com](https://platform.claude.com) — this button does it for you.
2. Sign up, or sign in if you already have a Claude Console account (this is separate from a claude.ai login).
3. Go to the API Keys page and click **Create key**. Give it any name.
4. Copy the key immediately — the console only shows it once.
5. Paste it back here.

You may need to add a payment method in the console before the key can make a real call.

**OpenAI:**

1. Open [platform.openai.com/api-keys](https://platform.openai.com/api-keys) — this button does it for you.
2. Sign up, or sign in if you already have an OpenAI platform account (this is separate from a ChatGPT login).
3. Under Billing, add a payment method — the key will not work until you do.
4. Back on the API keys page, click **Create new secret key**. Give it any name.
5. Copy the key immediately — it's shown only once.
6. Paste it back here.

## Provider boundary

Nothing outside `src/ai/` imports any provider's SDK or knows which one is active. The rest of the app talks to one interface.

```ts
export type AiCapability =
  | 'auditTrip' | 'draftDay' | 'parseBooking'
  | 'enrichPlace' | 'draftChecklist' | 'askTrip'

export interface AiProvider {
  readonly id: 'claude' | 'openai' | 'gemini' | 'none'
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

Four implementations live in `src/ai/`: `claude/`, `openai/`, `gemini/`, each wrapping that provider's own SDK behind the exact same methods, plus `none.ts`. A small registry picks the active one from whichever provider has a verified key stored, and swaps cleanly if the user changes their pick in settings.

`NullProvider` reports `available: false` and throws `AiUnavailableError` from every method. The UI checks `available` and renders no AI affordances at all when it is false. No greyed-out buttons advertising a feature the user cannot reach — this holds exactly the same whether there's no key at all or the chosen provider's key just failed verification.

## Nothing writes directly

Every capability returns a draft. Drafts land in the review queue:

- `draftDay` writes `day_items` with `kind = 'suggestion'`, `origin = 'ai'`, and a `rationale`
- `auditTrip` writes `flags`
- `parseBooking`, `enrichPlace` and `draftChecklist` return objects the user confirms in a form before any insert

Suggestions render in teal. Flags render as a banner on the day they concern plus a row in the review list. Accepting a suggestion sets `kind = 'plan'`, `accepted_at` and `accepted_by`. Dismissing soft-deletes it.

This is the single most important rule in the AI layer. The model is least reliable exactly where a wrong edit hurts most: travel times between two places, whether a museum shuts on Tuesdays, when a train booking window opens. A suggestion the user rejects costs nothing. A silent edit that moves dinner to a restaurant closed that night ruins an evening abroad.

## Request shape

Every adapter has to clear the same bar regardless of provider: structured output validated by a Zod schema before anything reaches the review queue, streaming for `askTrip`, image input for `parseBooking`'s boarding-pass-photo case, a web-search-backed tool for `enrichPlace` and the booking-window half of `auditTrip`, and some form of prompt caching so re-running an audit on an unchanged trip doesn't re-pay full input price. Confirm each provider's current SDK still covers all five before building that adapter — don't assume parity just because Claude's does.

One caveat already worth flagging: Gemini's free tier through AI Studio does not include context caching (a paid-tier feature on their side), so the "cache the trip, only the question changes" cost strategy below works on Claude and OpenAI but not on a Gemini free-tier key. Say so in the usage screen rather than let the user wonder why Gemini calls don't get cheaper on repeat.

### Claude adapter

Superseded by Phase 5's correction above (raw REST, not `@anthropic-ai/sdk` — that package doesn't support React Native). The real implementation is `src/ai/claude/request.ts` (the shared structured-output call, built for Phase 6's auditTrip) and `src/ai/claude/index.ts`. Wire shapes below were confirmed live against platform.claude.com's current docs when auditTrip was built, not assumed:

```json
{
  "model": "claude-opus-5-5",
  "max_tokens": 8000,
  "thinking": { "type": "adaptive" },
  "output_config": { "effort": "medium", "format": { "type": "json_schema", "schema": { "...": "..." } } },
  "fallbacks": "default",
  "system": [
    { "type": "text", "text": "SYSTEM_PROMPTS.auditTrip" },
    { "type": "text", "text": "serializeTrip(ctx)", "cache_control": { "type": "ephemeral" } }
  ],
  "messages": [{ "role": "user", "content": "..." }],
  "tools": [{ "type": "web_search_20260318", "name": "web_search", "allowed_callers": ["direct"] }]
}
```
Headers: `x-api-key`, `anthropic-version: 2026-10-21`, `anthropic-beta: server-side-fallback-2026-07-01`, plus `anthropic-dangerous-direct-browser-access: true` on web only (CORS).

Notes on each piece:

- **Model.** `claude-opus-5-5` (Opus 5.5, the current default per Anthropic's own guidance — cheaper and newer than the `claude-opus-5` this doc originally named). Expose a setting, because the user is paying. Do not quietly downgrade on their behalf
- **Thinking.** Adaptive. Opus 5.5 runs it by default; set it anyway so the intent is in the code
- **Structured outputs.** Every capability that writes to the database gets a JSON schema, and the parsed result is validated against the matching Zod schema before it reaches the queue. A schema mismatch is an error the user sees, not a half-written row
- **Refusal fallbacks.** On by default per Anthropic's guidance for Opus 5. Handle `stop_reason === 'refusal'` before reading content
- **Caching.** The serialized trip sits behind a cache breakpoint, with the volatile question after it. The serializer has to be byte-stable: sorted keys, no timestamps, no run IDs. Verify with `usage.cache_read_input_tokens` on the second call. If it reads zero, something in the prefix is moving
- **Streaming.** `askTrip` streams. Anything with a large `max_tokens` streams
- **Web search.** `enrichPlace` and the booking-window half of `auditTrip` use the server-side web search tool rather than recalled facts. Opening hours and booking windows change, and a confidently wrong answer about either is worse than no answer

### OpenAI and Gemini adapters

Not written yet, and deliberately not drafted here as code — don't guess SDK usage, same rule as the Claude block above. Each needs its own equivalent of every line item in the notes above (model/effort setting, structured output + Zod validation, refusal/safety handling, caching where the provider supports it, streaming for `askTrip`, a web-search tool for the two capabilities that need current facts), built against that provider's own current docs at the time, not inferred from the Claude shape. The one known structural difference to design around up front: Gemini's free tier doesn't get context caching (see above), so its adapter's cost story in the usage meter is "full price every call," not "cheap after the first."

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

Nothing AI-related is stored in Supabase — see `docs/supabase-plan.md`. Usage tracking is device-local only: a small local log (AsyncStorage, or a local-only table with no pull, no Realtime subscription, and no row in the mutation queue ever pointed at it) records provider, capability, model, token counts from the response's usage data, and an estimated cost per call, built entirely on-device. Settings reads that local log to show the running total for the month and a per-capability, per-provider breakdown.

The user is paying (except on Gemini's free tier, where "cost" is really "how close to the rate limit"), so show them the bill, or the quota, honestly per provider. It also makes the caching work visible on the two providers that support it: once the prefix is cached, the audit gets much cheaper to re-run, and they should be able to see that — call out plainly on a Gemini key that this doesn't apply. The trade-off is that this resets on a new device or a cleared app — accepted deliberately in exchange for not holding a cross-device record of someone's AI usage habits server-side.

## Key storage

One stored key per provider the user has set up, each under its own `expo-secure-store` entry keyed by provider id, so switching the active provider in settings never requires re-pasting a key already verified once.

| Platform | Storage | Notes |
| --- | --- | --- |
| iOS | `expo-secure-store`, Keychain | Default |
| Android | `expo-secure-store`, Keystore | Default |
| Web | In-memory for the session | `expo-secure-store` has no web implementation |

Web gets an explicit "remember this key on this device" opt-in that states it will be stored in browser storage and what that exposes. Default off. Do not quietly fall back to `localStorage`.

On paste, verify the key with a cheap live call before saving — a models-list-style request on each provider's own SDK, exact method confirmed per provider rather than assumed to match Claude's `models.list()`. Show which models it can reach. A key that fails verification never gets stored, and the failure message should distinguish "key is malformed" from "key is valid but billing isn't set up yet" wherever the provider's own error makes that distinguishable — the second one is a known, expected state on Claude and OpenAI, not a bug.

## Errors

- `stop_reason === 'refusal'` (or that provider's equivalent signal): check it before reading content, and surface the category rather than a generic failure
- Rate limits and 5xx: the SDK retries. Surface the delay rather than a spinner that never ends. On Gemini's free tier, a rate limit is the expected ceiling, not an outage, say so
- No network: the provider reports unavailable, every AI entry point hides, the planner keeps working
- No billing on file (Claude, OpenAI): a distinct, specific error pointing back at that provider's billing page, not a generic failure
- Schema validation failure: show it, log it to the local usage log with `status = 'error'`, write nothing to Supabase
