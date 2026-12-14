import type { SQLiteDatabase } from 'expo-sqlite'

/**
 * Bump this and add another `if (version < N)` block below ONLY for a
 * genuinely non-idempotent change -- the days v3->v4 rebuild below (drops
 * and renames a table) is the one example so far. PRAGMA user_version only
 * records that a device ran a given block once, not what that block
 * actually did at the time, so a device can get permanently stuck at a
 * version number without the side effect it's supposed to guarantee -- hit
 * this three times now (day_items, then places twice, the second time from
 * a device that stamped user_version = 8 without ever successfully running
 * the CREATE TABLE in that block). A plain `CREATE TABLE IF NOT EXISTS`
 * never needs a version gate: it's a no-op once the table exists, so it
 * belongs in the unconditional section at the bottom instead, where it
 * self-heals on every single launch regardless of what version a device is
 * stuck at. Only reach for a numbered block when the statement genuinely
 * can't run twice safely.
 */
const SCHEMA_VERSION = 4

export async function migrate(db: SQLiteDatabase) {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version')
  const version = row?.user_version ?? 0

  if (version < 1) {
    await db.execAsync(`
      -- Mirrors the columns src/app/index.tsx actually reads/writes, plus
      -- updated_at and deleted_at, which the sync layer needs even though
      -- no screen reads them directly yet. Add a column here the same day
      -- it's added to trips in docs/schema.sql, not before.
      CREATE TABLE IF NOT EXISTS trips (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );

      -- Table-agnostic on purpose -- every future trip-scoped table reuses
      -- this same queue rather than getting one of its own. See
      -- src/db/mutation-queue.ts.
      CREATE TABLE IF NOT EXISTS mutation_queue (
        id TEXT PRIMARY KEY NOT NULL,
        table_name TEXT NOT NULL,
        op TEXT NOT NULL,
        row_id TEXT NOT NULL,
        payload TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `)
  }

  if (version < 2) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS destinations (
        id TEXT PRIMARY KEY NOT NULL,
        trip_id TEXT NOT NULL,
        name TEXT NOT NULL,
        local_name TEXT,
        accent TEXT NOT NULL,
        sort TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );
      CREATE INDEX IF NOT EXISTS destinations_trip_id ON destinations (trip_id);
    `)
  }

  if (version < 3) {
    await db.execAsync(`
      -- The UNIQUE(trip_id, date) below turned out not to exempt
      -- soft-deleted rows, which permanently blocks re-adding a date once
      -- it's ever been removed -- see v4 below for the fix. Left as
      -- originally shipped since devices already past v3 don't re-run this.
      CREATE TABLE IF NOT EXISTS days (
        id TEXT PRIMARY KEY NOT NULL,
        trip_id TEXT NOT NULL,
        destination_id TEXT,
        date TEXT NOT NULL,
        headline TEXT,
        short_label TEXT,
        tag TEXT,
        is_day_trip INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        UNIQUE (trip_id, date)
      );
      CREATE INDEX IF NOT EXISTS days_trip_id ON days (trip_id);
    `)
  }

  if (version < 4) {
    // SQLite can't drop an inline UNIQUE constraint via ALTER TABLE, so the
    // table gets recreated without it and a partial unique index takes its
    // place -- scoped to deleted_at IS NULL, same pattern docs/schema.sql
    // uses for places. Without that scoping, a day that's ever been removed
    // (e.g. shrinking the trip's date range past it) keeps its old,
    // soft-deleted row sitting on that (trip_id, date) slot forever, so the
    // date can never be re-added -- it fails with a generic "Error
    // finalizing statement" on web, since expo-sqlite's wasm build doesn't
    // say which constraint a failure came from. Not idempotent (it drops and
    // renames a table), so this one genuinely needs the version gate.
    await db.execAsync(`
      CREATE TABLE days_v4 (
        id TEXT PRIMARY KEY NOT NULL,
        trip_id TEXT NOT NULL,
        destination_id TEXT,
        date TEXT NOT NULL,
        headline TEXT,
        short_label TEXT,
        tag TEXT,
        is_day_trip INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );
      INSERT INTO days_v4 SELECT id, trip_id, destination_id, date, headline, short_label, tag, is_day_trip, notes, updated_at, deleted_at FROM days;
      DROP TABLE days;
      ALTER TABLE days_v4 RENAME TO days;
      CREATE INDEX IF NOT EXISTS days_trip_id ON days (trip_id);
      CREATE UNIQUE INDEX IF NOT EXISTS days_trip_date_active ON days (trip_id, date) WHERE deleted_at IS NULL;
    `)
  }

  if (version < SCHEMA_VERSION) {
    await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`)
  }

  // ALTER TABLE ADD COLUMN can't run twice safely, so it'd normally want a
  // version gate like the blocks above -- but a column check is just as
  // safe and, unlike a version number, can't get permanently stuck ahead of
  // itself the way this file's own history already has (see the
  // SCHEMA_VERSION comment: a device stamped at user_version = 8 from a
  // migration that was later removed from this file would skip a `version <
  // 9` gate forever, even though it never actually got this column).
  // Already on `trips` in Supabase since the very first migration
  // (docs/schema.sql) -- never mirrored locally or shown anywhere until the
  // trip hero needed somewhere to put its description line.
  const tripColumns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(trips)')
  if (!tripColumns.some((c) => c.name === 'subtitle')) {
    await db.execAsync('ALTER TABLE trips ADD COLUMN subtitle TEXT')
  }

  // ISO 3166-1 alpha-2, set when a destination is added via the country
  // picker -- drives the hero gradient's colour (see design/country-colors.ts).
  // Same ADD-COLUMN-if-missing pattern as trips.subtitle above.
  const destinationColumns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(destinations)')
  if (!destinationColumns.some((c) => c.name === 'country_code')) {
    await db.execAsync('ALTER TABLE destinations ADD COLUMN country_code TEXT')
  }

  // Set on a city nested under a country destination; null on the country
  // row itself. Same ADD-COLUMN-if-missing pattern as country_code above.
  if (!destinationColumns.some((c) => c.name === 'parent_id')) {
    await db.execAsync('ALTER TABLE destinations ADD COLUMN parent_id TEXT')
  }

  // Unconditional and idempotent -- runs on every launch regardless of
  // user_version, so a table always gets created the moment this code
  // exists on a device, no matter what version number that device already
  // stamped. See the SCHEMA_VERSION comment above for why these don't use a
  // version gate the way the blocks above do.
  await db.execAsync(`
    -- The three-slot day editor. place_id stays unused until the places
    -- directory has a UI path to set it, but the column's here now so this
    -- table's shape already matches docs/schema.sql. No created_by/
    -- created_at columns, same as days/destinations -- those only ever
    -- travel through the mutation-queue payload, never stored locally.
    CREATE TABLE IF NOT EXISTS day_items (
      id TEXT PRIMARY KEY NOT NULL,
      trip_id TEXT NOT NULL,
      day_id TEXT NOT NULL,
      slot TEXT NOT NULL,
      place_id TEXT,
      text TEXT,
      kind TEXT NOT NULL DEFAULT 'plan',
      origin TEXT NOT NULL DEFAULT 'user',
      rationale TEXT,
      sort TEXT NOT NULL,
      accepted_at TEXT,
      accepted_by TEXT,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS day_items_day_id ON day_items (day_id, slot);

    -- The places directory. No sort column -- places aren't manually
    -- ordered, the UI groups them by destination then category instead
    -- (see src/app/trip/[id]/(tabs)/places.tsx).
    CREATE TABLE IF NOT EXISTS places (
      id TEXT PRIMARY KEY NOT NULL,
      trip_id TEXT NOT NULL,
      destination_id TEXT,
      name TEXT NOT NULL,
      local_name TEXT,
      category TEXT NOT NULL DEFAULT 'other',
      note TEXT,
      lat REAL,
      lng REAL,
      maps_query TEXT,
      booking_hint TEXT,
      external_url TEXT,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS places_trip_id ON places (trip_id, destination_id);

    -- The "Book before you go" checklist. done_by and for_member_ids-style
    -- attribution columns stay off this local mirror -- no member list to
    -- attribute them to yet, same reasoning as place_id on day_items above.
    CREATE TABLE IF NOT EXISTS checklist_items (
      id TEXT PRIMARY KEY NOT NULL,
      trip_id TEXT NOT NULL,
      title TEXT NOT NULL,
      due_label TEXT,
      due_at TEXT,
      note TEXT,
      place_id TEXT,
      external_url TEXT,
      done_at TEXT,
      sort TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS checklist_items_trip_id ON checklist_items (trip_id);

    -- Flights, trains, hotels and the like. for_member_ids and
    -- attachment_path stay off this local mirror -- no people picker or
    -- working Storage upload yet to write them.
    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY NOT NULL,
      trip_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      operator TEXT,
      reference TEXT,
      starts_at TEXT,
      ends_at TEXT,
      from_label TEXT,
      to_label TEXT,
      place_id TEXT,
      cost_cents INTEGER,
      currency TEXT,
      note TEXT,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS bookings_trip_id ON bookings (trip_id);

    -- The trip-wide wishlist -- things worth doing that haven't been
    -- slotted into a day yet. Shown on the trip overview, not its own tab
    -- (five tabs is already Material's own bottom-nav ceiling). No
    -- created_by/created_at/origin columns, same reasoning as the other
    -- unconditional tables above.
    CREATE TABLE IF NOT EXISTS ideas (
      id TEXT PRIMARY KEY NOT NULL,
      trip_id TEXT NOT NULL,
      title TEXT NOT NULL,
      note TEXT,
      place_id TEXT,
      sort TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ideas_trip_id ON ideas (trip_id);

    -- Problems an AI capability found, reviewed in trip/[id]/review.tsx.
    -- Nothing produces rows here yet (that starts in Phase 6's auditTrip) --
    -- this table exists now so the review screen has something real to
    -- read from day one. No created_by/created_at, same reasoning as the
    -- other unconditional tables above.
    CREATE TABLE IF NOT EXISTS flags (
      id TEXT PRIMARY KEY NOT NULL,
      trip_id TEXT NOT NULL,
      subject_type TEXT NOT NULL,
      subject_id TEXT,
      severity TEXT NOT NULL DEFAULT 'warn',
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      origin TEXT NOT NULL DEFAULT 'ai',
      resolved_at TEXT,
      resolved_by TEXT,
      dismissed_at TEXT,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS flags_trip_id ON flags (trip_id);

    -- Device-local only: no pull, no realtime subscription, no row ever
    -- enqueued for Supabase. docs/ai-layer.md is explicit that nothing
    -- AI-related is stored server-side, usage included -- this table is
    -- how Settings' usage screen shows a running total without that.
    CREATE TABLE IF NOT EXISTS ai_usage_log (
      id TEXT PRIMARY KEY NOT NULL,
      provider TEXT NOT NULL,
      capability TEXT NOT NULL,
      model TEXT NOT NULL,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      estimated_cost_usd REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ok',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ai_usage_log_created_at ON ai_usage_log (created_at);
  `)
}
