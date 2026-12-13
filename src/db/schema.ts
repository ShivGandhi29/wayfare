import type { SQLiteDatabase } from 'expo-sqlite'

/**
 * Bump this and add another `if (version < N)` block below when a table
 * changes shape -- never edit an already-shipped block, PRAGMA user_version
 * tracks which ones a given device has already run.
 */
const SCHEMA_VERSION = 6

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
    // say which constraint a failure came from.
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

  if (version < 5) {
    // The three-slot day editor. place_id stays unused until the places
    // directory exists (local and remote), but the column's here now so
    // this table's shape already matches docs/schema.sql and doesn't need
    // its own bump later just to add it. No created_by/created_at columns,
    // same as days/destinations -- those only ever travel through the
    // mutation-queue payload, never stored locally.
    await db.execAsync(`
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
    `)
  }

  if (version < 6) {
    // Backfill for any device that already stamped user_version = 5 before
    // the day_items table above existed in that block -- PRAGMA user_version
    // only records that version 5 ran once, not what it actually contained,
    // so a device in that state would otherwise never create this table.
    // IF NOT EXISTS makes this a no-op on devices that got it the first time.
    await db.execAsync(`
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
    `)
  }

  if (version < SCHEMA_VERSION) {
    await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`)
  }
}
