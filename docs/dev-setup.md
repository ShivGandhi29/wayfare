# Starting a dev session

Everything needed to pick this project back up: resuming the Claude Code conversation, starting the backend, and getting the app running on a simulator, emulator, or web. Written after a session that hit most of the gotchas below for real — each one is a fix that actually worked, not a guess.

## Fastest path

Already done this once and just need the commands:

```bash
cd ~/Documents/wayfare
supabase start                 # needs Docker Desktop running first
npx expo start                 # press i (iOS), a (Android), or w (web)
```

If it's been a while since the native side changed (a new native dependency, a config plugin), `expo start` isn't enough on its own — see **Running on a simulator or emulator** below.

## Resuming the Claude Code conversation

From a terminal in the project directory:

```bash
claude --continue    # or: claude -c
```

Picks up the most recent conversation in this directory with full context intact. To pick from several past sessions instead: `claude --resume` (or `-r`).

## Starting the backend (local Supabase stack)

```bash
supabase status       # see if it's already running, and get the URLs/keys
supabase start        # bring it up if not
```

Docker Desktop has to actually be running first — `supabase start` fails outright otherwise, not just slowly.

Once it's up, these are the pieces you'll actually use:

| What                                                                     | URL                                                       |
| ------------------------------------------------------------------------ | --------------------------------------------------------- |
| API (what `.env` should point at)                                        | `http://127.0.0.1:54421`                                  |
| Studio (browse tables, run SQL by hand)                                  | `http://127.0.0.1:54423`                                  |
| Inbucket (every email the stack "sends" lands here, including OTP codes) | `http://127.0.0.1:54424`                                  |
| Postgres, direct                                                         | `postgresql://postgres:postgres@127.0.0.1:54422/postgres` |

**`.env` has to point here, not at the hosted project.** Check it hasn't drifted:

```bash
cat .env
```

Should read:

```
EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54421
EXPO_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0
```

(That anon key is Supabase's published local-dev default — identical on every machine running the local stack, not a secret specific to this one.) If it's pointing at `https://<ref>.supabase.co` instead, something got switched to the hosted project — swap it back unless that's actually what you mean to test against, keeping in mind the hosted project's schema may not match whatever the local migrations currently say. `.env` is gitignored, so this never shows up in `git status`.

### If migrations changed since you last ran this

```bash
supabase db reset     # reapplies every migration from scratch, wipes local data
supabase test db      # runs the pgTAP suite -- should be all green
```

Local data loss is fine here: nothing in it is real, and the dev quick-sign-in accounts recreate themselves on first use.

**A second, separate thing to do after a new local migration lands: reload the app, not just let Fast Refresh patch it in.** `src/db/database.ts` opens the on-device SQLite connection once per JS session and caches it in a module-level singleton; the migration check (`PRAGMA user_version`) only runs the first time that's touched. If the app's been running continuously since before a new table existed, Fast Refresh happily hot-swaps the new `schema.ts` code in, but the already-open connection never re-checks it -- the symptom is `no such table: <name>` even though the migration file is completely correct and already applied to Postgres. A full reload (shake → Reload, or just relaunch) resets the JS runtime and fixes it immediately. This is a dev-loop quirk, not a bug worth engineering around: a real app launch always hits this fresh.

**Worth remembering while local and hosted can disagree:** local migrations applying correctly says nothing about whether your _hosted_ Supabase project has them. Nothing pushes there automatically — `supabase db push` (after `supabase link`) or running the SQL by hand in the dashboard are the only ways migrations reach a hosted project, and it's normal for the two to drift during active schema development. Don't assume "`.env` points local and tests pass" means hosted is caught up too.

### Known issue: `storage` fails its own health check

Pre-existing on this machine, not caused by anything in the app. `supabase start` / `supabase db reset` will hang and then fail with the `storage` container stuck unhealthy, logging `relation "migrations" does not exist`. Looks like a mismatch between the installed CLI (`2.33.5`) and freshly-pulled service images — the CLI itself nags about an available upgrade (`v3.6.0`) every time it runs, which is probably the real fix.

Workaround that gets everything else running:

```bash
# in supabase/config.toml, under [storage]:
#   enabled = false
supabase start
# once it's up, set enabled = true again in config.toml so the file reflects
# intent -- the already-running stack keeps storage off either way, only the
# NEXT start/reset would try it again
```

Nothing built so far (`trips`, `destinations`) touches storage, so this doesn't block any current work. It'll need solving for real once photos/avatars show up (Phase 4+).

## Running on a simulator or emulator

This app uses native modules (`expo-sqlite` for the offline layer, among others), so **Expo Go does not work** — it only bundles Expo's own native modules, not whatever a project adds on top. Every run needs either the Expo dev client (already set up) or a fresh native build when native deps change.

### Android

One-time per machine: the Android SDK tools need to be on `PATH`. If `adb`/`emulator` aren't found:

```bash
export ANDROID_HOME="$HOME/Library/Android/sdk"
export PATH="$PATH:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools"
```

Worth adding those two lines to `~/.zshrc` so it's permanent instead of re-exporting every session.

```bash
emulator -list-avds        # see what's available -- "Pixel_9" exists on this machine
emulator -avd Pixel_9 &     # start it, if nothing's running yet
adb devices                 # confirm it shows up as "device" (fully booted), not "offline"
npx expo run:android        # builds the dev client if needed, installs, launches, starts Metro
```

Once a dev client build is already installed on the emulator, `npx expo start` and pressing `a` is faster than re-running `expo run:android` — that command only needs to run again when a native dependency changes.

### iOS (Mac only)

```bash
npx expo run:ios
```

Needs Xcode installed with at least one simulator runtime. Same dev-client caveat applies: `expo run:ios` the first time or after a native dependency changes, `expo start` + press `i` otherwise.

**Known issue, already patched:** on a newer Xcode (this machine has 27.0 / Swift 6.4), the build fails with `cannot find 'axisBehavior' in scope` in `expo-dev-launcher`'s Swift code — it assumes Swift-compiler-version implies a specific SDK API is available, which doesn't hold on every Xcode release. Already fixed via `patch-package` (`patches/expo-dev-launcher+58.1.1.patch`), which reapplies automatically after `npm install` through the `postinstall` script — nothing to do unless `npm install` somehow skips that step, in which case run `npx patch-package` by hand. If a newer `expo-dev-launcher` ships a real fix, this patch (and the `postinstall` hook, if nothing else needs it) can go.

### Web

```bash
npx expo start --web
```

No dev-client/native-build step needed — `expo-sqlite` runs through WebAssembly on web (`metro.config.js` carries the required Metro config for that), everything else in the app runs the same as native. Airplane-mode testing doesn't really work here though, since a browser tab shares the host machine's network — use a simulator/emulator or a real device for that specific test.

### Real device (phone or tablet, iOS or Android)

This is the one that actually tests airplane mode for real — a simulator sharing the Mac's own network doesn't have a meaningful offline state to toggle. Install the dev client the same way as a simulator (`npx expo run:ios` / `npx expo run:android` with the device connected, or scan the QR code from `npx expo start` if it's already installed), then make sure the device is on the **same Wi-Fi network as the Mac**.

**Already handled, but worth knowing why it works:** a real device has no loopback relationship to the Mac at all — `127.0.0.1` from the phone means the phone itself, so a request to the local Supabase stack at that address doesn't error, it just goes nowhere, silently (this is exactly what a "no code arrived" failure on the dev quick-sign-in buttons looks like). `src/lib/supabase.ts`'s `resolveLocalUrl()` detects a real device (`expo-device`'s `Device.isDevice`) and substitutes the Mac's actual LAN IP, read from `expo-constants`' `Constants.expoConfig.hostUri` — the same host Metro itself is already being reached on, so there's nothing extra to configure. If it still can't connect: confirm the device is actually on the same network (not cellular, not a guest Wi-Fi that isolates clients from each other), and that nothing on the Mac is prompting to block incoming connections to Docker.

## Signing in once the app is open

Three ways in, pick based on what you're actually testing:

| Method                                                                | Needs                                                                     | Tests the sync layer?                                      |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------- |
| **Preview mode** ("Preview without a server" on the sign-in screen)   | Nothing — no stack, no network                                            | No. Screens only, see `PLAN.md`'s Offline and sync section |
| **Dev quick sign-in** (the `dev-alice`/`dev-bob`/`dev-carol` buttons) | Local stack running, native build (not web — Mailpit has no CORS headers) | Yes                                                        |
| **Real email OTP**                                                    | Local stack running (any platform)                                        | Yes                                                        |

For real email OTP on web or when you want to see the actual email: send the code, then open `http://127.0.0.1:54424` (Inbucket) and read it from there instead of typing an address you can't check.

**Fixed:** `supabase/config.toml`'s `[auth.rate_limit]` default of `email_sent = 2` per hour was unworkably low for actual testing, failing with "email rate limit exceeded" after a couple of attempts. It's `100` in the committed config now; if it ever needs raising further, edit it and `supabase stop && supabase start` for it to take effect.

**Fixed, but worth knowing about:** the dev quick-sign-in buttons (and the real "type a code" flow) depend on a 6-digit code actually being in the email -- Supabase's own default magic-link template doesn't include one unless a custom template adds `{{ .Token }}`. This wasn't wired up until this was actually hit; it's now `supabase/templates/magic_link.html`, registered in `config.toml`'s `[auth.email.template.magic_link]`. If "No code arrived" ever comes back after editing that template, check the actual email body (`http://127.0.0.1:54424`, or `GET /api/v1/message/<id>` for the full text, not just the search endpoint's truncated snippet) for the literal phrase `code: ######` before assuming it's a network problem — `src/lib/dev-auth.ts`'s parser looks for that exact text.

## Where to look next

- **`PLAN.md`** — the whole build plan, current status per phase, what's decided and why.
- **`docs/phase-2-verification.md`** — the specific checklist still open: the real airplane-mode test, end to end, on a device. Nothing substitutes for this, preview mode included.
- **`docs/schema.sql`**, **`docs/supabase-plan.md`**, **`docs/ai-layer.md`** — the data model, the Supabase/offline architecture, and the AI provider layer, each with the reasoning behind the decisions, not just the current shape.
