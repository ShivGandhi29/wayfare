# Trip kickoff suggestions: plan

A new trip currently has nothing but a name and two placeholder dates. This feature gives it a second screen where the user sets real dates, and a single AI call offers a horizontal row of destination suggestions sized to those dates — accept one and it becomes a real destination on the trip, dismiss it and it's gone.

This doc is a plan only. Nothing here is built yet. It's written to slot into the phases already in `PLAN.md` rather than restart them — see **Sequencing** at the bottom for where it actually fits.

## The flow

1. Trips list → type a name → **Create**. Today this inserts the trip and reloads the list in place. This feature changes that last step: after insert, navigate straight to the new trip (`router.push`), since there's now somewhere worth going.
2. The trip screen shows two date fields, empty/placeholder until set. Nothing AI-related appears yet.
3. Once both dates are valid (end on or after start), a **Get suggestions** button becomes enabled. Nothing fires automatically — see why under **Minimizing calls**.
4. Tapping it makes exactly one Claude call and shows a loading row in its place.
5. The row fills with destination cards (teal "suggested" styling, matching the review-queue semantic already established everywhere else in the app) — a name, a one-line reason it fits, Accept / Dismiss.
6. Accept turns one into a real `destinations` row. Dismiss just removes the card. Nothing else about the trip changes either way.

## What a trip looks like at creation, today

`trips.start_date` / `end_date` are `not null` (`docs/schema.sql`), and `index.tsx`'s `createTrip()` currently fills them with today / today+6 as a placeholder so the insert succeeds. That doesn't need to change — the new date screen just immediately offers to overwrite that placeholder with real dates via an `update`, the same RLS-gated write path every other edit will eventually use. No migration needed for this part.

## Where the suggestions live

No new table. `ideas` (`docs/schema.sql`) already has everything this needs: trip-scoped, an `origin` column that already distinguishes `'user'` from `'ai'`, no requirement to belong to a specific day. A suggestion is a row with `origin = 'ai'`; Accept inserts the corresponding `destinations` row (assigning the next unused accent from the palette in `docs/design-tokens.md`) and deletes the idea; Dismiss just deletes the idea. No new columns, no new migration, no new RLS policies — the existing `ideas_read`/`ideas_write` pair already covers it.

## The AI capability

A seventh capability alongside the six in `docs/ai-layer.md`:

```ts
suggestDestinations(input: { tripTitle: string; startDate: string; endDate: string }): Promise<DestinationSuggestion[]>
```

`DestinationSuggestion = { name: string; localName?: string; rationale: string }`. Structured output (`output_config.format`), capped at 4 items — there's no reason this needs to be a long list, and a short `max_tokens` keeps the one call this feature makes cheap by construction, not just by discipline.

## Minimizing calls — the actual point of this feature

This was the explicit ask, so it gets its own section rather than a bullet buried in the UI notes:

- **No auto-fire.** The call happens on an explicit button tap, never on blur, never on a date change, never on a timer. This is the single biggest lever — it means the number of calls this feature ever makes is exactly the number of times a human decided they wanted suggestions, not however many times a field happened to lose focus.
- **One call does the whole job.** Picking destinations and writing the one-line rationale happen in the same structured-output call — never a separate "validate" call followed by a "generate" call.
- **Idempotent per trip.** Before enabling the button, check whether unresolved `ideas` (`origin = 'ai'`) already exist for this trip. If they do, show those instead of calling again. Changing the dates after suggestions exist doesn't auto-regenerate — the button becomes "Regenerate suggestions" and makes clear that tapping it is a new, deliberate call (and discards the old ideas it replaces).
- **Cheap per call, not just infrequent.** Low or medium effort (this is a short creative task, not multi-step reasoning — `claude-api` skill's own guidance is to reach for low effort on exactly this kind of work), the system prompt behind a cache breakpoint so a second trip in the same session reuses the cached prefix, no app-level retry-on-failure loop (a failed call shows an error and a manual retry button, never an automatic second attempt).
- **Invisible, correctly, when there's no key.** The whole screen's AI affordances follow the existing `AiProvider`/`NullProvider` split — no key configured means no button, not a disabled one with an explanation, so there's no path to an accidental call with nothing to charge it to.
- **Logged where the user can see it.** Same local-only usage log as every other capability (`docs/supabase-plan.md`'s device-local decision) — the point of minimizing calls is partly trust, and trust is easier when the user can see the running total and watch it barely move.

## UI

- Horizontal `FlatList` of suggestion cards below the date fields, using the existing `Text`/`Button`/theme primitives in `src/design/` — nothing new to build there.
- Loading state is a short inline row, not a full-screen block — the date fields stay editable while a call is in flight.
- Before dates are valid: no row, no button. After valid dates, before the first tap: just the button. This keeps the screen calm and makes the one moment a call can happen obvious rather than ambient.

## Sequencing

This needs *some* AI plumbing to exist — at minimum, a way to know whether the user has a verified key, and one function that makes this specific call. That's a small slice of what `PLAN.md`'s Phase 5 ("AI plumbing") describes in full (the whole `AiProvider` interface, the key-setup screen, the usage meter). Two honest options, not a decision I'm making unilaterally here:

- **Build the full Phase 5 first**, then this feature is one more capability added to an interface that already exists. Cleaner, more in order, but this feature waits.
- **Build a narrow vertical slice now** — just `hasVerifiedKey()` and `suggestDestinations()`, skipping the key-settings screen and usage meter for the moment — so this ships sooner, with the understanding that it gets folded into the real `AiProvider` once Phase 5 lands properly rather than living as a one-off.

Worth your call once there's room to act on this plan rather than just write it down.
