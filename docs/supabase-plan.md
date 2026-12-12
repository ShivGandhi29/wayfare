# Supabase: what lives there, and what deliberately doesn't

Two decisions drive everything in this doc, both made deliberately rather than by default:

1. **Nothing Claude-related is stored in Supabase.** Not the prompt, not the model's response text, not a token/cost log, not a conversation history. The device already talks to Anthropic directly (BYOK, per `docs/ai-layer.md`) — this extends that boundary all the way through: your servers never hold a copy of what a user asked Claude or what it said back.
2. **The schema stays lean relational, not a blob.** Friends joining a trip means some shared server-side copy of the trip has to exist — there is no way around that — but every table only carries columns something in the app actually reads, nothing speculative, nothing "might want it later."

Everything below is the consequence of applying those two decisions to the schema already sketched in `docs/schema.sql`. Where this doc changes that file, this doc wins — `docs/schema.sql` has been updated to match.

## The two-tier map

Not every piece of app state is a Supabase row. Before going table-by-table, here's the split:

| Tier | Where it lives | Examples | Ever syncs to Supabase? |
| --- | --- | --- | --- |
| **Shared trip data** | Supabase Postgres, mirrored to every member's device by a local SQLite table per table, kept current via pull-on-start plus a Realtime `postgres_changes` subscription | Days, places, bookings, checklist, members, flags | Yes — this is the whole point of it |
| **Device-only state** | Keychain/Keystore, AsyncStorage, or just React state | The Anthropic API key, an in-progress Ask Wayfare question, which theme is picked, the sync-status indicator, scroll position | **Never.** No migration, no table, no column exists for these anywhere in Postgres |

Each local mirror table matches its one Postgres table's columns 1:1 (see `src/db/schema.ts`), so trimming a column out of Supabase trims it out of every device's local copy too. A lean server schema is a lean schema everywhere, not just a lean bill. The device-only tier is how the Claude-related decision above is actually enforced in code, not just in intent: there is no `ai_runs` table, no `prompt` column, no `response` column anywhere for a Realtime subscription to pick up, so there is nothing for a bug to accidentally leak into Postgres.

## What counts as "AI data" — and what doesn't

This needs to be precise, because the app's core feature (Claude auditing a trip and proposing changes) necessarily produces AI-authored content, and that content has to live somewhere for the review-queue UI to work at all.

**Excluded — never touches Supabase, under any column, on any table:**
- The user's free-text question to Ask Wayfare ("I want to go to the zoo, help me figure out when to go")
- Claude's full prose response to that question
- Any token count, cost estimate, or per-call usage log
- The serialized trip context sent as the prompt

**Included — these are ordinary trip content, not a conversation log:**
- `day_items.rationale` — a short, bounded, one-line explanation attached to a specific suggested item (e.g. "Ueno Zoo is closed Mondays, and 30 Mar is a Tuesday"). This is the suggestion's label, not a transcript. It's exactly as much data as a human collaborator leaving a note would add, and the review-queue UI needs it to be trustworthy rather than a black box.
- `flags` rows — the output of a trip audit (duplicate bookings, a closing-day conflict). Structured, bounded, tied to a specific day or booking. This is the product, not telemetry.

The test for which bucket something falls into: **would a human collaborator produce the same shape of data by hand?** A note on a suggestion, yes. A full chat transcript of how the suggestion was arrived at, no.

## Cost and usage tracking stays local-only

`docs/ai-layer.md` originally planned an `ai_runs` table logging model, token counts, and estimated cost per call, synced so a user could see spend across devices. That table is gone from `docs/schema.sql`.

Instead: the app keeps a small local log (AsyncStorage or a local-only SQLite table with no pull, no Realtime subscription, and no row in the mutation queue ever pointed at it) of token counts and estimated cost per call, built straight from `response.usage` on the client. The usage screen in settings reads that local log. It resets if the user switches devices or clears app data — a known, accepted trade-off for not having a cloud copy of "how much AI use this account generates," which is itself a mildly sensitive signal about someone's habits and not worth the row.

If cross-device spend visibility turns out to matter later, the fix is additive — a table storing only `{model, capability, input_tokens, output_tokens, cost_estimate, created_at}`, deliberately never the prompt or response — not a reversal of the no-AI-content rule above.

## Table-by-table

Full DDL is in `docs/schema.sql`. This is the why, not the what — read that file alongside this one.

| Table | Exists because | Deliberately excluded |
| --- | --- | --- |
| `profiles` | Mirrors `auth.users` with the display fields the UI needs | No settings, preferences, or device info — those are device-only |
| `trips` | The root everything else hangs off | No "last opened at," no view-count, no analytics column |
| `trip_members` | Who's in a trip and what they can do | No presence/online-status column — Realtime handles that transiently, it doesn't need a row |
| `trip_invites` | Share-code redemption, server-role-only | Never client-readable at all, so there's no risk of it becoming a general-purpose table people query |
| `destinations` | Groups days/places by city, drives the accent colour | — |
| `places` | The directory | No cached geocoding metadata beyond lat/lng — if the app needs more later (address, phone number), add the column then, not speculatively now |
| `days` | One row per calendar day | — |
| `day_items` | The itinerary itself | `rationale` stays (see above); no "generated_by_model" or prompt-id column — nothing in the UI needs to trace a suggestion back to a specific API call |
| `checklist_items` | Pre-trip booking list | — |
| `bookings` | Flights, trains, hotels | Attachment is a Storage path (`attachment_path`), never bytes in a column — see below |
| `ideas` | The backlog | — |
| `flags` | Trip-audit output | — |
| ~~`ai_runs`~~ | **Removed.** See above | |

## Storage, not the database, for files

Anything that's actually a file — a booking confirmation photo, eventually a trip cover image — goes in a Supabase Storage bucket, with only its path stored in Postgres (`bookings.attachment_path` already anticipates this). Never base64 a file into a column. v1 plans no avatar or cover-photo upload; if that's added later, same rule applies.

## Retention: soft-deleted doesn't mean forever

The offline-sync design needs soft deletes (`deleted_at`) so a delete can propagate to a device that was offline when it happened — but "soft deleted" shouldn't quietly mean "kept indefinitely." A scheduled Edge Function (or a `pg_cron` job, whichever is less infrastructure) hard-deletes rows where `deleted_at` is older than 30 days. That's long enough for every member's device to have synced the delete, short enough that a soft-deleted row isn't effectively permanent storage by accident.

`trip_invites` is the one table worth a shorter window: a redeemed or expired invite code has no reason to exist after a few days. Purge those separately, faster.

## Auth

Email OTP, per the existing plan — no password to store, no password-reset flow to build or secure. `auth.users` is Supabase-managed; `profiles` only adds what the UI displays.

One thing phase 1 surfaced by actually building it: Supabase creates the `auth.users` row on sign-up, but nothing creates the matching `profiles` row — and `trips.owner_id` (along with everything else that references a person) points at `profiles`, not `auth.users`. The fix is a client-side `upsert` into `profiles` on every auth state change (`src/lib/profile.ts`), gated by the existing `profile_self` RLS policy rather than a server-side trigger — one less thing living only in SQL, and `ON CONFLICT DO NOTHING` makes it a safe no-op after the first call. A trigger on `auth.users` would also work; this just needed fewer moving parts for what it does.

## RLS, unchanged

The `is_member(trip)` / `can_edit(trip)` security-definer helper pattern from `docs/schema.sql` doesn't change based on anything in this doc — data minimization is about what columns exist, RLS is about who can read the columns that do. Both matter; neither substitutes for the other. pgTAP coverage for these policies is still a phase-1 requirement, not optional.

## Free tier headroom

Checked against Supabase's current published limits, not assumed from memory:

| Limit | Wayfare's shape | Realistic ceiling |
| --- | --- | --- |
| 500 MB database | A fully-built trip is ~60–100 KB of rows; call it 300 KB with index overhead to be pessimistic | ~1.6M trips — not a real constraint at any scale this app will reach |
| 1 GB file storage | Profile photos are the only bytes stored anywhere in the schema | See below — the one limit worth engineering for |
| 5 GB egress/month | Realtime pushes row deltas, not full re-downloads; the only full re-fetch is pull-on-start. Photos are the main bandwidth cost | Only a concern at real user-growth scale with unresized photos |
| 50,000 MAU | Irrelevant for a friends-and-family trip planner | Not applicable |
| Realtime: 200 concurrent connections | Live presence / co-editing | Would need 200 people editing trips at the same instant |
| 2 active projects, pauses after 1 week idle | Not a capacity limit — an operational gotcha during development | Unpause takes 10 seconds in the dashboard; just don't be surprised by it |

**Storage is the only number that actually moves.** An unresized phone photo (3–8 MB) only fits ~150–300 per gigabyte. A photo resized client-side before upload (30–120 KB) fits 8,000–30,000 in the same space. The fix is a client-side rule, not a Supabase setting:

- Resize to roughly 512×512 before the photo ever leaves the device — `expo-image-manipulator`, already a dependency, no new tooling
- Set the `avatars` bucket's own file-size limit to something like 500 KB server-side, as a backstop against a bad upload rather than the actual sizing strategy
- Never store bytes in a column — `profiles.avatar_path` is a Storage object path, same rule as `bookings.attachment_path`

To create the bucket itself: Dashboard → Storage → New bucket → name it `avatars`, leave it **not** public (reads go through a signed URL or an RLS-gated path, not an open bucket), and set the file size limit field right there in the creation dialog — simplest and avoids guessing at column names for a raw SQL insert. Equivalently, from the client: `supabase.storage.createBucket('avatars', { public: false, fileSizeLimit: '500KB', allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] })`.

## Open questions

- Is 30 days the right hard-delete window, or should it be shorter for a travel app where trips are short-lived and most sync gaps resolve within days, not weeks?
- Once a hosted/metered AI tier exists (see `PLAN.md`'s BYOK risk note), billing *requires* some server-side usage record. That's a deliberate, future reversal of the local-only decision above for that tier specifically — flagging now so it isn't a surprise later.

### Resolved

- ~~`profiles.home_city` and `profiles.avatar_path` — keep or cut?~~ **Keep `avatar_path`**, with the size discipline above; it's the one piece of this doc the user explicitly asked for ("friends' profiles and profile photos, limited in size"). `home_city` stays too, seeded for the People screen's "which city are they flying from" context — small enough not to be worth a separate decision.
