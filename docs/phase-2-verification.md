# Phase 2 verification: what's left

**Update:** the create-offline half of this actually ran for real (iOS Simulator, Wi-Fi off) and found a genuine bug — a trip created offline stayed stuck "Syncing 1" forever after reconnecting. Root cause was an RLS policy gap (`trip_read` couldn't see a trip that had never been inserted, which the sync queue's upsert needs in order to check for a conflict at all), fixed in migration `20261213021913_trip_read_owner_fallback.sql` and locked in with a new pgTAP test — see `PLAN.md`'s Phase 2 status for the full writeup. That fix was never re-verified live afterward (the stuck local item should flush on its own next trigger — reconnect again, or relaunch — now that the server-side policy is fixed, but nobody's confirmed it actually did). The rest of the checklist below — force-quit-and-relaunch-while-still-offline, and the final row-landed-in-Postgres check — hasn't been run at all yet.

Everything in `src/db/` type-checks, lints, and bundles clean, and the Realtime/RLS piece has a passing pgTAP test. What's below is the full checklist, for finishing the parts that are still actually unverified.

**Not a substitute for this:** the sign-in screen's "Preview without a server" button (`src/lib/preview-mode.ts`). It's real and it's useful — zero backend, zero setup, good for iterating on screens — but it works by skipping the entire sync layer: no real auth, no pull, no realtime, no mutation queue. It proves the local SQLite layer renders screens correctly. It proves nothing about sync, which is the entire point of Phase 2. Don't let "I previewed it and it worked" stand in for the checklist below.

## 1. Clear the rate limit that blocked this last time

`supabase/config.toml` currently has:

```toml
[auth.rate_limit]
email_sent = 2
```

Two emails an hour makes any real sign-in testing impractical. Bump it for local dev — this file never ships, it's dev-stack-only config:

```toml
email_sent = 100
```

Then restart the stack so the change takes effect:

```bash
supabase stop
supabase start
```

## 2. Test on a simulator or device, not web

Airplane mode is the whole point of this test, and a browser tab on your laptop doesn't have a meaningful offline state to toggle. Use the iOS Simulator or an Android emulator (or a real device against your local stack, which needs the Android/iOS loopback handling `src/lib/supabase.ts` already does).

```bash
npx expo start
```

Press `i` for iOS or `a` for Android.

## 3. Sign in the fast way

The sign-in screen exposes quick-sign-in buttons for the seeded `dev-alice@wayfare.test` / `dev-bob@wayfare.test` / `dev-carol@wayfare.test` accounts when it detects you're on the local stack (`src/lib/dev-auth.ts`) — native only, since Mailpit has no CORS headers for a browser to read the code itself. Tap one rather than typing an email and fetching a code by hand.

## 4. The actual test

1. **Turn on airplane mode.** Physical device: the real toggle. Simulator: iOS Simulator shares the Mac's network, so there's no in-simulator airplane-mode switch — toggle Wi-Fi off on the Mac itself, or use Network Link Conditioner. Android emulator has a real airplane-mode toggle in Extended Controls.
2. **Create a trip.** Type a title, tap Create. It should appear in the list immediately, with no error and no spinner that waits on anything. The sync indicator (top right) should show **Offline** — `isOnline` being false wins over the pending count in `src/lib/sync-context.tsx`'s status logic, so this is the correct badge while genuinely offline, not "Syncing 1".
3. **Force-quit the app** (not just background it — fully kill it from the app switcher) **and relaunch it, still offline.** The trip should still be there, and the indicator should still read **Offline**. This is the real test of "local SQLite is the source of truth" — if it only survived because React state never remounted, this step catches that.
4. **Turn the network back on.** The indicator should briefly switch to **Syncing 1** while the queued write flushes, then disappear entirely (back to nothing) once it lands — see "Syncing" below for why disappearing is correct, not a bug.
5. **Confirm it actually landed in Postgres.** Either open Supabase Studio at `http://127.0.0.1:54423` and look at the `trips` table, or:
   ```bash
   supabase db dump --data-only -t trips 2>/dev/null | grep <your trip title>
   ```
   The row should have the right `owner_id` / `created_by`, matching the account you signed in as.

## What "pass" looks like

- No error at any step.
- The trip survives a full app kill while still offline — not just a screen navigation.
- The sync indicator reads **Offline** the entire time there's no network, switches to **Syncing 1** once reconnected, then disappears once the row is confirmed in Postgres, not before.
- The row in Postgres matches what you typed, with your account as owner.

## If something's off

- **Indicator never clears after reconnecting**: check `supabase status` — if `auth` or `rest` aren't healthy, the flush has nothing to talk to. Also check the Metro/device log for `flushMutationQueue` warnings (`src/db/mutation-queue.ts` logs the Supabase error it got and stops there to preserve order).
- **Trip vanishes on relaunch**: means the local SQLite write isn't actually surviving a cold start — look at `src/db/database.ts`'s `getDb()` and confirm the app isn't somehow getting a fresh/different db file path per launch.
- **Row never appears in Postgres even though the indicator cleared**: the indicator reads the local queue, not Supabase's response — if this happens, the upsert in `flushMutationQueue` is succeeding against the wrong table/columns; check the Metro log for the actual Supabase error, since a clean flush with no error logged but no row in Postgres would be the one genuinely surprising outcome here, worth flagging back rather than assuming it's your setup.

## Not covered by this test

Two separate, known things from the Phase 2 build that have nothing to do with the above and don't need re-testing here:

- The `storage` service failing its own health check locally (likely a Supabase CLI version mismatch — the CLI itself keeps suggesting an upgrade). Not used by `trips`, irrelevant until Phase 4 touches photos.
- Everything about a _second_ device/member seeing the same trip via Realtime — that needs two signed-in sessions and is really a Phase 4 (Friends) concern once invites exist, not a Phase 2 gate.
