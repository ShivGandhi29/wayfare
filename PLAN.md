# Wayfare: build plan

A standalone project — no connection to Detour or appdetour.com. A trip planner for iOS, Android and web. One codebase. It works on a plane with no signal, syncs to Supabase when there is a connection, lets you bring friends into a trip, and adds AI on top as an optional layer (the user picks Claude, OpenAI or Gemini and brings their own key) that suggests and checks but never silently edits anything.

## Status

- **Click-through prototype**: done. `prototype/index.html` — open it in a browser (any static server; `file://` won't work because the extension sandbox blocks it, e.g. `npx serve prototype`). Phone and web shells, light and dark, every screen in the IA below wired up with sample data.
- **Phase 0 (scaffold)**: done. Expo + Expo Router + TypeScript strict, ESLint (`eslint-config-expo`) and Prettier matching your Detour conventions, the design tokens and theme provider in `src/design/`, all three fonts loading, and a tokens gallery at `dev-tokens`. `npx tsc --noEmit` and `npx eslint .` are both clean.
- **Phase 1 (Supabase + auth)**: done. Migrations, RLS policies, and 19 pgTAP tests, all verified against a real local Supabase stack — not just written and assumed (`docs/supabase-plan.md` has the four real bugs that surfaced along the way). Email OTP sign-in, `Stack.Protected` route gating, a minimal trips list + create-trip screen. Ends exactly where the plan said it would: a signed-in user creating an empty trip from the web app. **Still points at the local dev stack** (`.env`) — pointing it at your real hosted project just means swapping two values; see `.env.example`.
  **A fifth real bug, found later (Phase 3 session):** "verified" here never actually exercised typing a code from the email — the local stack's email template was never customized, so Supabase's own default magic-link template shipped with no `{{ .Token }}` in it at all. The 6-digit code `sign-in.tsx` asks for, and `src/lib/dev-auth.ts` parses out of Mailpit, genuinely never existed in the email body; a real user hitting "Send code" and checking their inbox would have hit the exact same wall. Fixed with a custom template (`supabase/templates/magic_link.html`, wired up in `config.toml`'s `[auth.email.template.magic_link]`) that includes both the code and the link. Confirmed fixed by sending a real OTP and reading the code back out of the actual email body, not just assumed from the config change.
- **Phase 2 (offline layer)**: built for `trips`, the one table in use at the time — see `src/db/` and Offline and sync below. The realtime-publication piece is verified the same way Phase 1's RLS was: pgTAP tests (`supabase/tests/realtime_test.sql`) against the real local stack. The whole module graph, including the web wasm/SQLite path (`metro.config.js`), bundles clean with zero errors. Separately: the local stack's `storage` service is currently failing its own health check on this machine (looks like a CLI 2.33.5 / freshly-pulled-image version mismatch, unrelated to anything in this phase) — re-enabled in `config.toml` but not yet working; leave it for whenever Phase 4 (photos) actually needs it, or try the CLI upgrade the stack keeps suggesting.
  **The airplane-mode test finally ran for real, and found a real bug.** Create a trip offline, it saves instantly; reconnect, and it stayed stuck "Syncing 1" forever. Root cause (confirmed by reproducing it directly against Postgres, not just reasoned about): the mutation queue upserts for retry safety (`insert ... on conflict (id) do update`), and Postgres's RLS integration for that statement shape requires the row be SELECT-able just to check for a conflict — `trip_read`'s original policy (`is_member(id)`) is false for a trip that's never been inserted, since the owner's own `trip_members` row only exists once `trips_seed_owner` has already fired on a _successful_ insert. Chicken and egg, specific to a brand-new row syncing for the first time. Fixed by widening `trip_read` to `is_member(id) or owner_id = auth.uid()` (migration `20261213021913_trip_read_owner_fallback.sql`) — confirmed `trip_write` needed no change, since the actual conflict-handling branch never runs when there's no real conflict. A new pgTAP test (`rls_policies_test.sql`) reproduces the exact failing shape so this can't silently regress. pgTAP now at 21.
  **A second, architectural gap, found by actually switching between dev accounts on one device.** All accounts saw the same trips. The local SQLite mirror has no concept of whose data it holds — it's one shared file regardless of which account is signed in, so `pullTrips()` for account B just adds to whatever account A already cached, never clearing it. The exact same gap also explains a "Syncing 1" that genuinely never would have cleared: a trip queued under one identity, left stuck trying to flush under whatever session happened to be active later, rejected by RLS forever once the two don't match (confirmed directly: the stuck row's `owner_id` pointed at a dev-alice uid that a later `supabase db reset` during this session had already wiped and reissued differently — an artifact of local dev-stack churn, not something a real user's session would hit, but the underlying "local cache is not identity-scoped" gap is real regardless). Fixed with an identity check in `SyncProvider` (`src/lib/sync-context.tsx`, `src/db/clear.ts`): the local mirror now remembers which identity it belongs to and wipes itself — trips, destinations, days, and the mutation queue together — the moment that identity changes, preview mode's fixed id included, before pulling anything for the new one. Anything still queued at that moment is discarded on purpose: it belongs to a session that's going away, with no safe way to flush it as someone else.
- **Phase 3 (core trip UI, no AI)**: in progress. Two tables done end to end on the Phase 2 pattern (local mirror in `src/db/schema.ts`, trip-scoped pull + realtime in `src/db/sync.ts` via `useTripSync`, `queries/`/`mutations/`): `destinations`, then `days` (entities only — date + destination assignment; the real three-slot day editor is still ahead). The trip screen (`src/app/trip/[id]/index.tsx`) now has add/list UI for both. `sort` columns go through a shared fractional-indexing helper (`src/lib/sort-key.ts`) rather than each table inventing its own ordering, set up for `day_items`/`checklist_items`/`ideas` to reuse later. pgTAP is at 20 tests (the realtime-publication check is now one `results_eq` covering every table rather than one assertion per table, so it stays flat as more tables join).
  **Date UI**: creating a trip now navigates straight into it (matching `docs/feature-trip-kickoff-suggestions.md`'s plan), where trip start/end dates are editable via a real picker (`src/design/date-field.tsx` + `.web.tsx` -- `@expo/ui`'s native SwiftUI/Jetpack Compose picker on iOS/Android, a plain HTML date input on web, same pattern as `use-color-scheme`'s platform split) instead of being stuck at creation-time placeholders forever; the day-date field uses the same component. This also surfaced and fixed a real correctness gap: `flushMutationQueue` was upserting every non-delete mutation, including updates, which fails for a partial payload (e.g. "just the two date fields") missing the table's other NOT NULL columns -- `update` ops now use a real `UPDATE`, `insert` keeps the upsert. Verified live (web, preview mode): full create-trip-navigate-in-set-dates-add-destination-add-day flow works, zero console errors from the app itself (only the known OPFS reload quirk, unrelated). One minor UX bug found and fixed in the same pass: the day-date field showed a sensible default (the trip's start date) before the user ever touched it, but the underlying state stayed `null`, so "Add" stayed disabled despite a valid-looking date on screen.
  **Actually run this time, not just type-checked**: an Android dev client built and launched via `expo run:android` (needed `ANDROID_HOME` set — see `docs/dev-setup.md`), and an iOS dev client via `expo run:ios` — which hit a real compile error (`expo-dev-launcher` 58.1.1's Swift code assumes Swift-compiler-version implies SDK-API availability; this machine's Xcode 27/Swift 6.4 breaks that assumption), fixed with a `patch-package` patch (`patches/expo-dev-launcher+58.1.1.patch`) rather than edited and forgotten. The days feature itself was exercised live (web, preview mode): creating a day with a destination renders correctly end to end, and real testing caught two genuine bugs before they'd have surfaced later — a duplicate-date error that relied on parsing expo-sqlite's error message, which on web throws a useless generic string instead of surfacing the actual constraint, replaced with a pre-check that works the same on every platform (`src/db/mutations/days.ts`); and a web-only OPFS sync-access-handle race on reload shortly after a write, transient and not data loss, documented in `src/db/database.ts`.
  **`day_items` (the three-slot day editor)**: built on the same pattern as `destinations`/`days`, plus a new day detail screen (`src/app/trip/[id]/day/[dayId].tsx`) with five slot sections (morning/afternoon/evening, then transport/food) — text-only items for now, `place_id`/`rationale`/`accepted_at` all left null until the places directory and AI layer exist. Verified live against a real signed-in session (not just preview mode, since realtime only runs for a real session), which surfaced two real regressions from this same change, both fixed: `useTripSync` double-subscribing to the same Supabase realtime channel whenever two trip-scoped screens for one trip were mounted at once (Expo Router keeps earlier screens mounted underneath newer ones) — fixed with a refcounted subscription shared per `tripId`; and a day row's `Pressable` nesting another `Pressable` (the destination chips) inside it, which React Native Web renders as a literal nested `<button>` — fixed by splitting the tap target to just the header row. Also fixed two unrelated bugs this same pass: `flushMutationQueue` stopped the *entire* queue in order on the first failure, so one permanently-failing mutation (RLS rejection, a constraint violation) blocked every other write behind it forever — permanent Postgres error codes now get dropped instead of retried — and a genuine race between the trip overview's own "ensure a day exists for every date in range" sync and `pullDays`/realtime apply, which could both write a day for the same date under different ids and throw an uncaught SQLite `UNIQUE` violation — fixed with an atomic `INSERT ... ON CONFLICT ... DO NOTHING` on the local-insert side and a clear-the-impostor-first step on the remote-authoritative side (`src/db/sync.ts`).
  **`places` (the places directory)**: same mechanical pattern again (local mirror, pull + realtime, `queries/mutations/places.ts`), plus a new `src/app/trip/[id]/places.tsx` screen, referencing `prototype/index.html`'s `screenPlaces()` for the UI shape — search, an all/per-destination filter chip row, and results grouped by destination then category. Scoped to what a hand-planned trip needs today: name, destination (required), one of the 8 Postgres `place_category` values, and a note; `local_name`/`lat`/`lng`/`maps_query`/`booking_hint`/`external_url` all stay null, same "column's there, nothing writes it yet" reasoning as `day_items`' own `place_id`. No edit UI beyond delete in this pass. Verified live (web, preview mode): add a place, it renders under the right destination/category immediately; search and the destination filter both narrow the list correctly; reload persists; delete removes it and collapses the now-empty category section; zero console errors. pgTAP at 21 tests. Hit the "already-shipped block" trap a third time on a real device (confirmed with a one-off debug log: `user_version` was already stamped past the places-creating block, table still didn't exist) — a version-bump backfill patched it twice (once for `day_items`, once for `places`) but a device can apparently get stuck at any version number a flaky bundle/build cycle manages to stamp, so patching it per-table forever wasn't going to hold. Fixed at the root in `src/db/schema.ts` instead: numbered `if (version < N)` blocks are now reserved only for genuinely non-idempotent changes (the one real example being the `days` v3→v4 table rebuild); every plain `CREATE TABLE IF NOT EXISTS`/`CREATE INDEX IF NOT EXISTS` (`day_items`, `places`) moved into an unconditional block that runs on every single `migrate()` call regardless of `user_version`, so they self-heal no matter what version a device is stuck at. `SCHEMA_VERSION` dropped back to 4 (the last genuinely gated migration) since nothing after it needs gating anymore.
  **Bottom tab bar**: navigation inside a trip had been ad-hoc inline text links ("← Trips", "Places →") with no actual tab bar, despite `PLAN.md`'s own Screens section documenting "a tab bar inside each trip" as the intended IA. Restructured `src/app/trip/[id]/` into `_layout.tsx` (a `Stack` wrapping the tab group and the day screen) + `(tabs)/_layout.tsx` (a text-only `Tabs` navigator — Overview, Places — no icon library, same reasoning as the day row's plain "›") + `(tabs)/index.tsx` and `(tabs)/places.tsx` (the two screens, moved as-is); `day/[dayId].tsx` stays a sibling Stack screen outside the tab group, pushed over the tab bar. Root `_layout.tsx`'s `Stack.Screen name='trip/[id]/index'` became `name='trip/[id]'` to match. Hit one real bug live-testing on web: `useLocalSearchParams` doesn't reliably carry the ancestor `[id]` segment into a Tabs leaf when it's reached by pressing the tab bar rather than a fresh URL match — switching to the Places tab after landing on Overview left `id` empty and silently rendered its "no destinations yet" empty state despite destinations existing — fixed by switching both tab screens to `useGlobalSearchParams`, which reads the whole matched URL regardless of which leaf is focused. Verified live (web): tab switching both ways, day detail pushes over the tab bar and "← Trip" correctly pops back to it, zero console errors.
  **Day items linked to places**: `day_items.place_id` existed in both Postgres and the local mirror from the start but was never wired up in the UI, since the places directory didn't exist yet when `day_items` was built — a day item was pure free text, with no connection to the place of the same name saved in the Places tab. Fixed by adding a per-slot "pick a place" chip row to the day editor (`src/app/trip/[id]/day/[dayId].tsx`), reusing the `chip`/`chipDot` tokens from `places.tsx` including each place's destination accent dot: tapping a chip creates the item with `place_id` set and no typing required, scoped to the day's own destination (or every trip place if the day has none), excluding places already added to that specific slot so the row doesn't keep re-offering what's already there. Free text is unchanged and still the only option for anything not in the directory. `createDayItem` (`src/db/mutations/day-items.ts`) now takes optional `text`/`placeId` instead of a required `text`, validating at least one is present (mirrors Postgres's `item_has_content` check locally); `getDayItems` now selects `place_id`. No changes needed to `src/db/sync.ts` or `src/db/schema.ts` -- the sync layer already read and wrote `place_id` in both directions, it just had nothing populating it locally until now. Verified live (web, preview mode): the chip row renders per slot with the right destination accent color, tapping a chip adds the item and removes that slot's chip for it (other slots keep it), free-text add still works alongside it, reload persists the place-linked item's name, removing it brings its chip back, zero console errors.
  **Quick-add a new place from the day view**: the per-slot chip picker only offered places already saved in the Places tab, so adding a place discovered mid-planning ("let's go to X in the afternoon") still meant a trip to the other tab first. Added a `+ Save "<text>" as a new place` link under each slot's free-text row (`day/[dayId].tsx`), shown only when the slot has draft text and the day has an assigned destination (a place needs one, same as the Places tab's own required destination chip). Tapping it calls `createPlace` with the typed text as the name, scoped to the day's destination, with a slot-based default category (morning/afternoon → sight, evening → night, transport → transit, food → food) so it stays a one-tap action with no category prompt, then `createDayItem` with the new place's id -- the same two calls `places.tsx`'s own form makes, just without the explicit form. Wrong category is cheap to notice and fix later from the Places tab; there's no category-edit UI yet either way. Verified live (web, preview mode): the link appears only with draft text and only when the day has a destination; tapping it creates the place (confirmed in the Places tab, filed under the right category), adds the item, and the new place immediately appears as a pickable chip in every other slot; zero console errors.
  **Full place fields, checklist, bookings and a schematic map**: the China-trip reference artifact's exact data model (`P` record: city/category/name/local name/note/maps query/booking hint, plus a separate lat/lng table) turned out to already match `places`' own unused columns end to end (`docs/schema.sql`/`src/db/sync.ts` already declared/synced `local_name`/`lat`/`lng`/`maps_query`/`booking_hint`/`external_url`; only `queries/places.ts`/`mutations/places.ts`/`places.tsx` never read or wrote them). Wired those up: a collapsed "More details" disclosure on the add-place form, and a redesigned place card (local name in `fonts.local`, a `colors.booking` badge for `booking_hint`, a Google Maps/Google Search/Amap link row built from the artifact's own `g()`/`s()`/`am()` URL formulas, an "On map" link gated on both coordinates being set). Added `'tech'` to the `place_category` enum (its own migration, since Postgres can't add an enum value alongside other DDL). Built `checklist_items` and `bookings` end to end for the first time -- both tables already existed in Postgres with RLS from `init_schema.sql` but had no local mirror, sync, or screen: added `CREATE TABLE`s to `src/db/schema.ts`, `upsertLocal*`/`pullX`/`subscribeXRealtime` to `src/db/sync.ts` (copy of the `places` pattern), `queries/mutations` for both, wired both into `useTripSync`/`acquireTripRealtime`, and two new migrations adding them to the `supabase_realtime` publication (pgTAP's `realtime_test.sql` value list extended to match). `checklist.tsx` (progress header, due-label badge, done-toggle, optional linked place) and `bookings.tsx` (grouped by `kind`, not by traveller like the artifact -- no member list exists yet to group by) are new tab screens; both keep every real date/time in free-text fields (`due_label`/`title`/`operator`) exactly like the artifact does, rather than building a time-of-day picker. Added `map.tsx`: a schematic (no map tiles) pan/pinch/zoom pin renderer, matching `PLAN.md`'s own "offline falls back to a schematic renderer" line almost exactly -- built on `react-native-gesture-handler`'s `Gesture.Pan`/`Gesture.Pinch` and `react-native-reanimated` shared values, both already-installed dependencies, zero new ones added. Required adding `GestureHandlerRootView` to the app root (`src/app/_layout.tsx`), which nothing had needed until now. Hit one real reactivity bug while testing live: the scale bar's label read a Reanimated shared value directly during render, which doesn't trigger a re-render on its own, so it froze at whatever it last read instead of updating as the user zoomed -- fixed with `useAnimatedReaction` bridging the shared value into real React state via `runOnJS`. The new `react-hooks/immutability` lint rule (bundled in `eslint-plugin-react-hooks` 7.x's React Compiler rules) flags every `sharedValue.value = ...` assignment as if it were mutating an immutable hook return; disabled per-block with a comment explaining why, since that's exactly how Reanimated's API is designed to be used. Verified live (web, preview mode): place fields round-trip through the form into the card's link row and badge correctly; checklist add/toggle-done/remove and the live progress count all work; a flight booking's cost (`1250.50` + `AUD`) round-trips through `cost_cents` correctly; the map renders a pin, pans/zooms, the scale bar updates reactively, tapping a pin opens the info sheet, and the "On map" deep link from a place card correctly selects that place's destination and opens its sheet; zero console errors throughout. Not done this pass: `for_member_ids`/`attachment_path` on bookings (no people picker or working Storage yet), the map's label-collision-avoidance (the artifact's nice-to-have, skipped), and grouping bookings by traveller (same reason as `for_member_ids`).
  **Ideas (wishlist) and a timeline strip**: the last two items in Phase 3's original scope ("Timeline strip, day cards, day editor, places directory, checklist, bookings, ideas"). `ideas` already existed in Postgres with RLS from `init_schema.sql` (same "designed but never wired up" state `checklist_items`/`bookings` were in before the previous pass) -- gave it the same mechanical treatment: a `CREATE TABLE` in `src/db/schema.ts`, `upsertLocalIdea`/`pullIdeas`/`subscribeIdeasRealtime` in `src/db/sync.ts`, `queries/mutations/ideas.ts`, wired into `useTripSync`/`acquireTripRealtime`, a new migration adding it to the `supabase_realtime` publication, and `realtime_test.sql`'s value list extended to 8 tables (pgTAP count stays at 21 -- it's one `results_eq` per publication, not one per table). Deliberately **not** a sixth tab: `ui-ux-pro-max`'s own `bottom-nav-limit` guideline caps bottom navigation at 5, and the tab bar was already at exactly 5 (Overview/Places/Map/Checklist/Bookings) after the previous pass. Ideas lives as a panel on the Overview screen instead (add form -- title, optional note, optional linked place chip row -- plus a simple card list with Remove), right after "Add a destination". Also built `TimelineStrip` (`src/design/timeline-strip.tsx`), a trip-at-a-glance horizontal bar on the Overview screen, right under the trip title: one colored segment per contiguous run of days sharing a destination, width-proportional to how many days that run spans, using the same accent each destination already shows on day cards and map pins (`docs/design-tokens.md` describes this as the third of three places that color should appear -- this pass is what actually builds it). Segments carry a visible text label underneath (not color alone, per `color-not-only`), and the whole strip collapses into one `accessible` element with a single summary label (e.g. "Tokyo: 3 days, Unassigned: 4 days") rather than one announcement per segment. Verified live (web, preview mode): with no day-destination assignments, the strip correctly renders as one full-width "Unassigned" segment; assigning a destination to one day immediately reflows it into a proportional colored segment labeled with that destination's name; an idea added with a linked place persists across a tab switch away and back, and removing it collapses the list correctly; the tab bar still shows exactly 5 tabs; zero console errors throughout.
  **Still ahead**: `trips`/`destinations`/`days`/`day_items`/`places`/`checklist_items`/`bookings`/`ideas` exist, plus the tab bar IA, day-items-to-places linking, a schematic map, and a timeline strip -- Phase 3's full original scope is now built. People (Phase 4), the AI layer (Phases 5-6), real map tiles (Phase 7), and attaching files to a booking are all still to come.

## Decisions already made

| Question      | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Why                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AI auth       | Bring your own key, user's choice of provider: Claude, OpenAI or Gemini. Each key is pasted in-app, verified live, stored in device Keychain/Keystore, never in Supabase                                                                                                                                                                                                                                                                                                                                                                                                        | None of the three has a consumer OAuth a third-party app can use, and a ChatGPT Plus / Claude Pro or Max / Gemini app subscription is not an API credential for any of them — BYOK ships now with zero token cost to you. Gemini is the one provider with a real no-card free tier, so it's offered as the easy default; Claude and OpenAI both need billing on file before a key works |
| Offline       | True offline-first. Local SQLite is the source of truth, syncs bidirectionally to Supabase                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | People use travel apps abroad on bad roaming. Read-only caching would fail the main use case                                                                                                                                                                                                                                                                                            |
| Platforms     | Expo universal: one codebase for iOS, Android and web via Expo Router and React Native Web                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Matches the stack you already run in Detour                                                                                                                                                                                                                                                                                                                                             |
| AI posture    | Every Claude output lands in a review queue as a suggestion. Nothing writes to the trip until the user taps accept                                                                                                                                                                                                                                                                                                                                                                                                                                                              | The model is weakest at travel times and opening hours, which is exactly where a silent wrong edit does damage                                                                                                                                                                                                                                                                          |
| Supabase data | Lean relational schema (one row per day/place/item, trimmed to used columns only), and nothing Claude-related — no prompts, responses, or usage logs — ever stored server-side                                                                                                                                                                                                                                                                                                                                                                                                  | Keeps the BYOK boundary real end to end, and keeps the server schema no bigger than what friends-sharing-a-trip actually requires. Full reasoning and table-by-table map in `docs/supabase-plan.md`                                                                                                                                                                                     |
| Cost policy   | No hidden costs, anywhere in the stack, for the life of this project. Every new dependency gets its pricing model _and_ its maturity checked before it's adopted — free-tier usage caps, idle-deactivation clauses, never-left-beta libraries, and the actual self-hosted/OSS cost (your time and a server) all count as a cost or a risk to disclose, not just a subscription price. Default to the option with no vendor, no usage tier, and no beta dependency when it meets the requirement; keep a paid/hosted/less-finished option as a named fallback, never the default | Stated explicitly after the PowerSync sync-engine choice turned out to default to a vendor with a metered free tier without that tradeoff being surfaced up front, then tightened again after the Legend-State replacement turned out to need a beta-only release for the one feature (`syncedSupabase`) it was picked for                                                              |

## Stack

- Expo SDK (latest stable) + Expo Router, TypeScript strict
- Supabase: Postgres, Auth, Storage, Realtime, Edge Functions
- Hand-rolled offline layer: `expo-sqlite` as the local source of truth, a small table-agnostic mutation queue for writes made offline, Supabase Realtime (`postgres_changes`) for pulling in other members' changes. No sync library — Legend-State's own sync helpers for this (`syncedSupabase`, its Expo SQLite persist plugin) turned out to live only in its beta-only v3 line, never shipped on a stable release, so this is hand-built on stable dependencies only: no vendor, no usage tier, no beta risk. Conflict resolution is last-write-wins only, which the data model already leans on (see Offline and sync). Escalate to PowerSync (self-hosted Open Edition stays free; their Cloud free tier deactivates idle projects after a week) only if last-write-wins turns out to lose edits that actually matter in practice
- `fractional-indexing` for every `sort` column (`destinations`, `day_items`, `checklist_items`, `ideas`) — one shared ordering scheme (`src/lib/sort-key.ts`) rather than each table inventing its own, and the one that actually supports inserting between two siblings once drag-reorder is built
- `@anthropic-ai/sdk`, `openai`, and `@google/genai`, one per AI provider the user can pick, all called straight from the device so the user's key never touches your servers
- react-native-maps on native, MapLibre GL on web, plus a schematic grid renderer for offline (see Maps)
- `@expo/ui` for native system pickers (its SwiftUI/Jetpack Compose date picker is the first one in use, for trip and day dates) — native-only like `@react-native-community/datetimepicker`, so a web-specific counterpart is a plain HTML input behind the same import path, platform-split the same way `use-color-scheme` already is
- luxon for dates and timezones, matching Detour
- Reanimated + Gesture Handler, @gorhom/bottom-sheet, @shopify/flash-list
- EAS Build and Submit, expo-updates for over-the-air fixes
- `patch-package` (dev dependency, `postinstall` hook) for the rare native-dependency fix that can't wait on upstream — currently patching `expo-dev-launcher` for a Swift build error on newer Xcode (`patches/`, explained in Phase 3's status line above)

Pin every version at scaffold time and verify the Anthropic, OpenAI and Google GenAI SDK surfaces against current docs before writing against them — all three have moved since this plan was first drafted (the Anthropic console itself moved from `console.anthropic.com` to `platform.claude.com`), so re-check rather than trust what's already written here. Same applies to `expo-sqlite` and `expo-network` for the offline layer below — check the SDK docs matching whatever Expo version is actually installed, not this doc.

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
    settings/ai.tsx           provider picker + per-provider key setup
  src/
    design/                   tokens, theme provider, text/button/card primitives
    components/               shared, platform-agnostic
    features/
      trips/ days/ places/ checklist/ bookings/ members/ map/ ideas/
      ai/                     review queue UI, key setup, usage meter
    db/
      database.ts             expo-sqlite connection, migration runner
      schema.ts               local table definitions: trip-scoped mirrors + the mutation queue
      sync.ts                 pull-on-start + Realtime postgres_changes, applied into the local mirror
      queries/                typed reads, one file per feature
      mutations/              every write goes through here: optimistic local write + enqueue
    ai/
      provider.ts             AiProvider interface, provider registry
      claude/                 ClaudeProvider: @anthropic-ai/sdk, prompts, JSON schemas
      openai/                 OpenAiProvider: openai SDK, same prompts/schemas adapted per provider
      gemini/                 GeminiProvider: @google/genai SDK, same prompts/schemas adapted per provider
      none.ts                 NullProvider for offline mode or no key set
      context.ts              trip serializer, cache-friendly and stable
    lib/                      supabase, auth, deep links, dates, connectivity, preview-mode (dev-only, screens with zero backend)
  supabase/
    migrations/
    functions/                invite redemption, anything needing a service role
  docs/
    schema.sql  supabase-plan.md  design-tokens.md  ai-layer.md
    feature-trip-kickoff-suggestions.md  dev-setup.md  phase-2-verification.md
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

One local SQLite table per trip-scoped Postgres table, read and written straight from the UI (local is the source of truth, reads never wait on the network), kept in sync with Supabase by three pieces that repeat per table:

1. **Pull on start.** A plain `select` against Supabase for everything the signed-in user can read, upserted into the local mirror. Runs once per session (and again on reconnect after a stretch offline).
2. **Realtime apply.** A `postgres_changes` subscription per table (needs that table added to the `supabase_realtime` publication — easy to forget, pgTAP now checks for it, see `supabase/tests/`) applies every insert/update/delete it receives straight into the local mirror. Requires `app.is_member`'s existing RLS policies, which Realtime enforces automatically for an authenticated connection — no separate authorization to write.
3. **Mutation queue.** Every local write goes: write the local mirror immediately (so the UI never waits), append a row to one shared, table-agnostic `mutation_queue` table, then try to flush. The flush walks the queue in order and replays each row against Supabase; a failure stops the walk (preserving order) and leaves the rest queued for the next trigger — reconnect, app foreground, or the next new mutation.

Conflicts resolve last-write-wins per row (an `updated_at`-guarded upsert on the local mirror, the server's own trigger-maintained `updated_at` for the real conflict), which is the right trade for a trip planner: the cost of losing one edit to a note is low, and fractional indexing removes the ordering collisions that would actually hurt.

Built first and fully for `trips`, the one table the app currently uses — see `src/db/`. Extending to each new table is mechanical as phase 3 adds its screens: a local table definition in `schema.ts`, a pull + realtime subscription in `sync.ts`, read/write functions in `queries/`/`mutations/`. Nothing about the mechanism changes per table.

The UI has to tell the truth about sync state. A small persistent indicator with three states: synced, pending with a count, and offline. Never show a spinner that implies the write failed when it is sitting in the queue.

**Preview mode** (`src/lib/preview-mode.ts`, dev-only, gated on `__DEV__`) is this architecture's own proof of concept: a "Preview without a server" button on the sign-in screen hands out a fake session with no real Supabase auth behind it, `enqueueMutation` no-ops instead of queuing writes that could never flush anywhere, and every pull/realtime effect in `SyncProvider` skips itself. What's left is exactly the local SQLite layer, which is enough on its own for every screen built so far — created and navigated a trip and a destination with the entire local Supabase stack stopped to prove it. Good for iterating on screens with nothing running; proves nothing about the sync layer itself, see `docs/phase-2-verification.md` for that.

Supabase Realtime layers on top for presence and live edits when everyone is online. It is a nicety, not the sync mechanism.

## The AI layer

Full design in `docs/ai-layer.md`. The core of it:

Every AI feature sits behind one interface with four implementations: `ClaudeProvider`, `OpenAiProvider`, `GeminiProvider`, and `NullProvider` when no key is set. The UI reads `provider.available` and hides AI affordances when false. No code path outside `src/ai/` knows which provider is behind it.

```ts
export interface AiProvider {
  readonly id: 'claude' | 'openai' | 'gemini' | 'none'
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

The interface and the six capabilities behind it (trip audit, draft a day, paste a booking, enrich a place, draft the checklist, ask the trip) don't change per provider — only which SDK answers the call does. Each adapter gets its own prompts/schemas tuned to that provider's structured-output and tool-calling shape; see `docs/ai-layer.md` for the capability list and build order.

Setup is provider-first, not key-first: the user picks Claude, OpenAI or Gemini on `settings/ai.tsx` before ever seeing a paste field, because the steps to get a key — and whether it costs anything up front — differ per provider. Gemini needs only a Google account and no card; Claude and OpenAI both require billing on file before a key works. Full step-by-step copy for each is in `docs/ai-layer.md`.

Each provider's key is verified live before it's stored (a cheap models-list-style call, exact method per SDK), stored with expo-secure-store under a key scoped to that provider id, and shown with which models it can reach. Web is the weak spot, because SecureStore has no web implementation. Default to session-only memory on web with an explicit "remember on this device" opt-in that states plainly what that means.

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

**2. Offline layer.** The local SQLite mirror, pull-on-start, Realtime apply, the mutation queue, the sync-state indicator. Built fully for `trips` first, the one table in use so far. Ends with: create a trip in airplane mode, kill the app, reopen it, turn on wifi, watch it land in Postgres.

**3. Core trip UI, no AI.** Timeline strip, day cards, day editor, places directory, checklist, bookings, ideas. Ends with a trip planned by hand end to end. This is the point where the app is already useful and the AI layer is provably optional.

**4. Friends.** Invites, deep links, redemption function, roles, Realtime presence. Ends with two accounts editing one trip on two devices.

**5. AI plumbing.** Provider interface, NullProvider, the provider picker, per-provider key setup and verification (Claude, OpenAI, Gemini), trip serializer, a local (device-only, unsynced) usage log and meter, review queue UI with nothing in it yet. Ends with a verified key on any of the three providers and a working usage screen.

**6. AI features.** Audit first, then draft day, booking parse, place enrichment, checklist draft, ask. Each one ships behind its own flag, implemented once per provider adapter. Ends when every feature writes only into the review queue, on whichever provider the user picked.

**7. Maps.** Both renderers, the offline fallback, place sheet, deep links out.

**8. Ship.** Accessibility pass, dark mode audit, empty and error states, app icons and splash, EAS build profiles, store listings, privacy disclosures covering the key storage and what leaves the device, submission.

## Risks

**BYOK friction will cost you users.** Pasting an API key is a wall most people will not climb, even with Gemini's card-free path lowering it. The whole plan leans on the app being worth using with the AI switched off, which is why phase 3 ships a complete planner. Revisit a hosted tier once there are users to measure.

**Three providers is three times the adapter to maintain.** Each of Claude, OpenAI and Gemini ships SDK changes on its own schedule, and the plan has already been bitten once by stale assumptions (the Anthropic console itself moved from `console.anthropic.com` to `platform.claude.com` between this plan being drafted and now). Re-verify each provider's current SDK surface, console URL, and key-creation steps at build time rather than trust what's written in `docs/ai-layer.md` — treat anything provider-specific in these docs as a snapshot, not a guarantee.

**Web key storage is genuinely weaker than native.** Say so in the UI rather than pretending otherwise.

**Travel-time and opening-hours reasoning is where the model will be wrong.** Never auto-apply. Always show the reasoning next to the suggestion so the user can judge it. Prefer web search over recalled facts for anything time-sensitive.

**App Store review.** An app requiring a user-supplied API key has precedent, but the listing must not imply it gives access to a Claude subscription. If you later sell a hosted tier, guideline 3.1.1 pulls it into in-app purchase.

**Last-write-wins may not be enough forever.** Fine for a trip planner's actual collision risk today, but if real usage proves otherwise, the fallback is PowerSync's self-hosted Open Edition, not their Cloud tier — Cloud is free only up to 2GB synced / 500MB hosted / 50 clients, and idle free projects deactivate after a week, so it's a dev convenience, not a zero-cost production path.

**The hand-rolled queue is more code to own than a sync library would be.** That trade was made deliberately (see Cost policy) after Legend-State's own sync tooling turned out to be beta-only with no stable release, but it means the upload queue, the realtime-apply logic, and the last-write-wins upsert guard are all code this project maintains itself rather than a library's. Keep `src/db/sync.ts` and the mutation queue genuinely table-agnostic so each new table in phase 3 is additive, not a rewrite.

**RLS on shared trips.** Test it properly. This is the one bug class that leaks other people's data.

## Open questions

- **Name and bundle identifier** — scaffolded as `Wayfare` / `com.wayfare.app` as a placeholder in both `app.json` and the App Store sense. Neither is checked for availability yet; confirm both before EAS builds carry them anywhere real.
- Currency and cost tracking in v1, or leave expenses out
- Which third map provider matters to you. The source artifact used Amap for mainland China, which was the right call for that trip and will not generalise
