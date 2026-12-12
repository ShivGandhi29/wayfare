import type { SQLiteDatabase } from 'expo-sqlite'

/**
 * Bump this and add another `if (version < N)` block below when a table
 * changes shape -- never edit an already-shipped block, PRAGMA user_version
 * tracks which ones a given device has already run.
 */
const SCHEMA_VERSION = 2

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

  if (version < SCHEMA_VERSION) {
    await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`)
  }
}
