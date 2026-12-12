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

| What | URL |
| --- | --- |
| API (what `.env` should point at) | `http://127.0.0.1:54421` |
| Studio (browse tables, run SQL by hand) | `http://127.0.0.1:54423` |
| Inbucket (every email the stack "sends" lands here, including OTP codes) | `http://127.0.0.1:54424` |
| Postgres, direct | `postgresql://postgres:postgres@127.0.0.1:54422/postgres` |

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

Needs Xcode installed with at least one simulator runtime. Not exercised this session (built and tested on Android and web) — same dev-client caveat applies: `expo run:ios` the first time or after a native dependency changes, `expo start` + press `i` otherwise.

### Web

```bash
npx expo start --web
```

No dev-client/native-build step needed — `expo-sqlite` runs through WebAssembly on web (`metro.config.js` carries the required Metro config for that), everything else in the app runs the same as native. Airplane-mode testing doesn't really work here though, since a browser tab shares the host machine's network — use a simulator/emulator or a real device for that specific test.

## Signing in once the app is open

Three ways in, pick based on what you're actually testing:

| Method | Needs | Tests the sync layer? |
| --- | --- | --- |
| **Preview mode** ("Preview without a server" on the sign-in screen) | Nothing — no stack, no network | No. Screens only, see `PLAN.md`'s Offline and sync section |
| **Dev quick sign-in** (the `dev-alice`/`dev-bob`/`dev-carol` buttons) | Local stack running, native build (not web — Mailpit has no CORS headers) | Yes |
| **Real email OTP** | Local stack running (any platform) | Yes |

For real email OTP on web or when you want to see the actual email: send the code, then open `http://127.0.0.1:54424` (Inbucket) and read it from there instead of typing an address you can't check.

**Known gotcha:** `supabase/config.toml`'s `[auth.rate_limit]` has `email_sent = 2` per hour, which is unworkably low for actual testing and will fail with "email rate limit exceeded" after a couple of attempts. Bump it for local dev:

```toml
[auth.rate_limit]
email_sent = 100
```

Then `supabase stop && supabase start` for it to take effect.

## Where to look next

- **`PLAN.md`** — the whole build plan, current status per phase, what's decided and why.
- **`docs/phase-2-verification.md`** — the specific checklist still open: the real airplane-mode test, end to end, on a device. Nothing substitutes for this, preview mode included.
- **`docs/schema.sql`**, **`docs/supabase-plan.md`**, **`docs/ai-layer.md`** — the data model, the Supabase/offline architecture, and the AI provider layer, each with the reasoning behind the decisions, not just the current shape.
