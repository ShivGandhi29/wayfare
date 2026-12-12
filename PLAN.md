# Wayfare: build plan

A standalone project — no connection to Detour or appdetour.com. A trip planner for iOS, Android and web. One codebase. It works on a plane with no signal, syncs to Supabase when there is a connection, lets you bring friends into a trip, and adds Claude on top as an optional layer that suggests and checks but never silently edits anything.

## Status

- **Click-through prototype**: done. `prototype/index.html` — open it in a browser (any static server; `file://` won't work because the extension sandbox blocks it, e.g. `npx serve prototype`). Phone and web shells, light and dark, every screen in the IA below wired up with sample data.
- **Phase 0 (scaffold)**: done. Expo + Expo Router + TypeScript strict, ESLint (`eslint-config-expo`) and Prettier matching your Detour conventions, the design tokens and theme provider in `src/design/`, all three fonts loading, and a tokens gallery at `dev-tokens`. `npx tsc --noEmit` and `npx eslint .` are both clean.
- **Phase 1 (Supabase + auth)**: done. Migrations, RLS policies, and 19 pgTAP tests, all verified against a real local Supabase stack — not just written and assumed (`docs/supabase-plan.md` has the four real bugs that surfaced along the way). Email OTP sign-in, `Stack.Protected` route gating, a minimal trips list + create-trip screen. Ends exactly where the plan said it would: a signed-in user creating an empty trip from the web app. **Still points at the local dev stack** (`.env`) — pointing it at your real hosted project just means swapping two values; see `.env.example`.
- **Phase 2 onward**: not started.

## Decisions already made

| Question | Decision | Why |
| --- | --- | --- |
| Claude auth | Bring your own key. User pastes an Anthropic API key, stored in device Keychain/Keystore, never in Supabase | Anthropic has no consumer OAuth a third-party app can use, and a Claude Pro/Max subscription is not an API credential. BYOK ships now with zero token cost to you |
| Offline | True offline-first. Local SQLite is the source of truth, syncs bidirectionally to Supabase | People use travel apps abroad on bad roaming. Read-only caching would fail the main use case |
| Platforms | Expo universal: one codebase for iOS, Android and web via Expo Router and React Native Web | Matches the stack you already run in Detour |
| AI posture | Every Claude output lands in a review queue as a suggestion. Nothing writes to the trip until the user taps accept | The model is weakest at travel times and opening hours, which is exactly where a silent wrong edit does damage |
| Supabase data | Lean relational schema (one row per day/place/item, trimmed to used columns only), and nothing Claude-related — no prompts, responses, or usage logs — ever stored server-side | Keeps the BYOK boundary real end to end, and keeps the server schema no bigger than what friends-sharing-a-trip actually requires. Full reasoning and table-by-table map in `docs/supabase-plan.md` |

## Stack

- Expo SDK (latest stable) + Expo Router, TypeScript strict
- Supabase: Postgres, Auth, Storage, Realtime, Edge Functions
- PowerSync for the offline layer (local SQLite, bidirectional sync, upload queue). Self-hostable if you would rather not add a hosted dependency. Fallback option if it feels heavy: Legend-State `syncedSupabase`, less infrastructure and last-write-wins only
- `@anthropic-ai/sdk` called straight from the device, so the user's key never touches your servers
- react-native-maps on native, MapLibre GL on web, plus a schematic grid renderer for offline (see Maps)
- luxon for dates and timezones, matching Detour
- Reanimated + Gesture Handler, @gorhom/bottom-sheet, @shopify/flash-list
- EAS Build and Submit, expo-updates for over-the-air fixes

Pin every version at scaffold time and verify the PowerSync and Anthropic SDK surfaces against current docs before writing against them. Several Claude API shapes changed through 2025 and 2026.

## Repo layout

Single Expo app, no monorepo. Web comes out of the same tree.

```
wayfare/
  app/                        expo-router routes
    (auth)/sign-in.tsx
    (tabs)/trips.tsx
    trip/[id]/
      index.tsx               overview
      days.tsx                day by day
      day/[dayId].tsx         single day
      places.tsx  map.tsx  checklist.tsx  bookings.tsx
      ideas.tsx  people.tsx  review.tsx
    join/[code].tsx
    settings/ai.tsx
  src/
    design/                   tokens, theme provider, text/button/card primitives
    components/               shared, platform-agnostic
    features/
      trips/ days/ places/ checklist/ bookings/ members/ map/ ideas/
      ai/                     review queue UI, key setup, usage meter
    db/
      schema.ts               PowerSync client schema
      queries/                typed reads, one file per feature
      mutations/              every write goes through here
    ai/
      provider.ts             AiProvider interface
      claude/                 ClaudeProvider, prompts, JSON schemas
      none.ts                 NullProvider for offline mode
      context.ts              trip serializer, cache-friendly and stable
    lib/                      supabase, auth, deep links, dates, connectivity
  supabase/
    migrations/
    functions/                invite redemption, anything needing a service role
    sync-rules.yaml           PowerSync bucket definitions
  docs/
    schema.sql  supabase-plan.md  design-tokens.md  ai-layer.md
    feature-trip-kickoff-suggestions.md
```

## Data model

Full SQL sketch in `docs/schema.sql`. The shape:

- `profiles` mirrors `auth.users`
- `trips` is the root. Everything else carries `trip_id` so sync buckets and RLS stay simple
- `trip_members` holds the friend list with a role of owner, editor or viewer
- `trip_invites` holds share codes, consumed through an Edge Function
- `destinations` are the cities, each with its own accent colour that drives the whole UI
- `places` is the directory: name, local-language name, category, note, coordinates, maps query, booking lead time
- `days` is one row per calendar day, tied to a destination, with a headline and a day-trip flag
- `day_items` is the itinerary itself: a day, a slot (morning, afternoon, evening, transport, food), an optional place reference, free text, and a `kind` of `plan` or `suggestion`
- `checklist_items` is the pre-trip booking list with deadlines and progress
- `bookings` holds flights, trains, hotels and tours, with `for_member_ids` so each traveller sees their own legs
- `ideas` is the backlog of things that did not make the plan
- `flags` holds the problems Claude finds: duplicates, impossible travel times, closing days, date typos

No table logs prompts, responses, or AI usage. See `docs/supabase-plan.md` for the full data-minimization plan and exactly where that line is drawn.

Four rules that make offline work:

1. Clients generate `uuid` primary keys, so a row created on a plane keeps its identity after sync.
2. Every synced table has `created_at`, `updated_at`, `deleted_at`, `created_by`. Deletes are soft, because a hard delete cannot propagate to a device that is offline.
3. Ordering uses fractional indexing on a text `sort` column, not integers. Two people inserting into the same day offline then produce different keys instead of fighting over position 3.
4. No database defaults the client cannot reproduce. The local SQLite row and the Postgres row have to agree.

## Row level security

Two security-definer helpers do all the work and sidestep the recursive-policy trap on `trip_members`:

```sql
app.is_member(trip uuid) -> boolean
app.can_edit(trip uuid)  -> boolean   -- owner or editor
```

Read policies call `is_member`. Write policies call `can_edit`. `trips` adds an owner-only policy for deletion and transfer. `trip_invites` is readable by code through an Edge Function with the service role, never direct.

Test the policies with pgTAP and run them in CI. RLS bugs on a shared trip leak other people's travel plans, so this is not optional.

## Offline and sync

PowerSync syncs one bucket per trip the user belongs to:

```yaml
bucket_definitions:
  trip:
    parameters: select trip_id from trip_members where user_id = request.user_id()
    data:
      - select * from trips where id = bucket.trip_id
      - select * from days where trip_id = bucket.trip_id
      # and so on for every trip-scoped table
```

Local writes queue and replay in order. Conflicts resolve last-write-wins per row at the server, which is the right trade for a trip planner: the cost of losing one edit to a note is low, and fractional indexing removes the ordering collisions that would actually hurt.

The UI has to tell the truth about sync state. A small persistent indicator with three states: synced, pending with a count, and offline. Never show a spinner that implies the write failed when it is sitting in the queue.

Supabase Realtime layers on top for presence and live edits when everyone is online. It is a nicety, not the sync mechanism.

## The Claude layer

Full design in `docs/ai-layer.md`. The core of it:

Every AI feature sits behind one interface with two implementations. `ClaudeProvider` when a key is present, `NullProvider` when it is not. The UI reads `provider.available` and hides AI affordances when false. No code path outside `src/ai/` knows Claude exists.

```ts
export interface AiProvider {
  readonly id: 'claude' | 'none'
  readonly available: boolean
  supports(c: AiCapability): boolean
  draftDay(input: DraftDayInput): Promise<DraftDayResult>
  auditTrip(input: TripContext): Promise<TripFlag[]>
  parseBooking(input: { text?: string; image?: ImageRef }): Promise<BookingDraft>
  enrichPlace(input: { name: string; city: string }): Promise<PlaceDraft>
  draftChecklist(input: TripContext): Promise<ChecklistDraft[]>
  askTrip(input: { question: string; ctx: TripContext }, onDelta: (s: string) => void): Promise<string>
}
```

Six features, in build order:

1. **Trip audit.** Scan the whole trip for duplicates, items on the wrong day, travel times that do not fit, places closed on that weekday, booking windows about to pass, date typos. Writes `flags`. This is the highest-value feature and the one the source artifact proves out.
2. **Draft a day.** Given a destination, a date and the unscheduled places, propose morning, afternoon and evening. Lands as `suggestion` items.
3. **Paste a booking.** Drop in a confirmation email or photograph a ticket, get a structured `bookings` row to confirm.
4. **Enrich a place.** Local-language name, category, opening hours, how far ahead to book. Uses the server-side web search tool.
5. **Draft the checklist.** Build the pre-trip booking list from the destinations and dates.
6. **Ask the trip.** Streamed answers over the trip context: "what do I need to book this week?"

Model defaults to `claude-opus-5` with adaptive thinking and server-side fallbacks enabled. Anything that writes to the database goes through structured outputs and validates against a Zod schema before it reaches the review queue. The serialized trip context sits behind a cache breakpoint so repeated calls on the same trip read from cache instead of paying full input price.

The key setup flow: paste key, verify it with a `models.list()` call, store with expo-secure-store, show which models the key can reach. Web is the weak spot, because SecureStore has no web implementation. Default to session-only memory on web with an explicit "remember on this device" opt-in that states plainly what that means.

## Design

Tokens and the full palette in `docs/design-tokens.md`, lifted from the artifact.

The look is editorial travel-itinerary: deep red and white, condensed display type over a clean body face, generous rules and borders, colour used to mean something rather than to decorate.

- Barlow Condensed 600/700 for headings, Inter 400/500/600 for body, Noto Sans SC for local-language names
- Red `#b8141d` is the brand. Yellow `#ffc93c` means "you need to book this". Teal `#0b5d66` means "Claude suggested this, you have not accepted it". Each destination carries its own accent that runs down the left edge of its day cards and colours its pins and timeline segment
- Light and dark both defined explicitly, with the dark hero dropping to `#4d0b10`
- Headings in sentence case. No all-caps section labels
- 44pt minimum targets, reduced motion respected, focus rings on web

Carrying the artifact's three colour meanings into the app is what makes the AI layer legible. A suggestion looks like a suggestion. A thing you have not booked looks urgent. You can tell at a glance what the app did and what you did.

## Screens

Trip list, then a tab bar inside each trip.

- **Overview.** Countdown, the timeline strip across the top (one tappable column per day, coloured by destination), what is next, open flags
- **Day by day.** The main screen. One card per day with a destination-coloured left edge, three slot columns on wide screens stacking on narrow, and a footer of transport, food and notes. Flags surface as an inline banner on the day they concern
- **Day detail.** Edit the three slots, reorder by drag, attach places, write notes
- **Places.** Filter by destination and category, search, cards grouped the way the artifact groups them, with deep links out to Apple Maps, Google Maps and a region-appropriate third option
- **Map.** See below
- **Checklist.** Pre-trip bookings with deadlines and a progress count
- **Bookings.** Flights, trains and hotels, grouped per traveller
- **People.** Members, roles, invite links
- **Review.** Pending suggestions and open flags in one queue, accept or dismiss each

## Friends

Invite by link. The owner generates a code, shares it however they like, and the recipient opens `wayfare://join/CODE` or the matching universal link. Redemption runs through an Edge Function so the invite row stays unreadable to clients. Roles are owner, editor and viewer, enforced in RLS rather than the UI.

Bookings carry `for_member_ids`, so a trip where one person flies in from a different city a day early renders correctly for everyone. The source artifact needed exactly this, which is a good sign it is not over-engineering.

## Maps

Two renderers behind one `<TripMap>` component.

Online, native uses react-native-maps and web uses MapLibre GL. Offline, both fall back to a schematic renderer: pins plotted at real coordinates on a plain grid with a scale bar, which is what the source artifact does. It is honest about having no street data and stays useful with no connection. Tapping a pin opens the place sheet either way.

Deep links out to the platform map app are the escape hatch for actual directions.

## Phases

Each phase ends with something you can run and look at.

**0. Scaffold.** Expo app, TypeScript strict, ESLint and Prettier matching Detour, design tokens and theme provider, fonts loading, a tokens gallery screen. Ends with the palette and type scale rendering on all three platforms.

**1. Supabase and auth.** Migrations, enums, RLS helpers, policies, pgTAP tests in CI. Email OTP sign-in. Ends with a signed-in user creating an empty trip from the web app.

**2. Offline layer.** PowerSync schema mirroring Postgres, sync rules, upload queue, the sync-state indicator, the mutation layer all writes go through. Ends with: create a trip in airplane mode, kill the app, reopen it, turn on wifi, watch it land in Postgres.

**3. Core trip UI, no AI.** Timeline strip, day cards, day editor, places directory, checklist, bookings, ideas. Ends with a trip planned by hand end to end. This is the point where the app is already useful and the AI layer is provably optional.

**4. Friends.** Invites, deep links, redemption function, roles, Realtime presence. Ends with two accounts editing one trip on two devices.

**5. AI plumbing.** Provider interface, NullProvider, key setup and verification, trip serializer, a local (device-only, unsynced) usage log and meter, review queue UI with nothing in it yet. Ends with a verified key and a working usage screen.

**6. AI features.** Audit first, then draft day, booking parse, place enrichment, checklist draft, ask. Each one ships behind its own flag. Ends when every feature writes only into the review queue.

**7. Maps.** Both renderers, the offline fallback, place sheet, deep links out.

**8. Ship.** Accessibility pass, dark mode audit, empty and error states, app icons and splash, EAS build profiles, store listings, privacy disclosures covering the key storage and what leaves the device, submission.

## Risks

**BYOK friction will cost you users.** Pasting an API key is a wall most people will not climb. The whole plan leans on the app being worth using with the AI switched off, which is why phase 3 ships a complete planner. Revisit a hosted tier once there are users to measure.

**Web key storage is genuinely weaker than native.** Say so in the UI rather than pretending otherwise.

**Travel-time and opening-hours reasoning is where the model will be wrong.** Never auto-apply. Always show the reasoning next to the suggestion so the user can judge it. Prefer web search over recalled facts for anything time-sensitive.

**App Store review.** An app requiring a user-supplied API key has precedent, but the listing must not imply it gives access to a Claude subscription. If you later sell a hosted tier, guideline 3.1.1 pulls it into in-app purchase.

**PowerSync is another vendor.** Budget for the paid tier or plan to self-host. The Legend-State path is the cheaper exit if the dependency bothers you.

**RLS on shared trips.** Test it properly. This is the one bug class that leaks other people's data.

## Open questions

- **Name and bundle identifier** — scaffolded as `Wayfare` / `com.wayfare.app` as a placeholder in both `app.json` and the App Store sense. Neither is checked for availability yet; confirm both before EAS builds carry them anywhere real.
- Currency and cost tracking in v1, or leave expenses out
- Which third map provider matters to you. The source artifact used Amap for mainland China, which was the right call for that trip and will not generalise
