import * as SQLite from 'expo-sqlite'

import { migrate } from './schema'

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null

/**
 * The local SQLite connection, opened once and reused everywhere. Local is
 * the source of truth for every screen -- this is never behind a loading
 * spinner the way a network call is, it just runs the migration the first
 * time anything in the app asks for it.
 */
export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync('wayfare.db').then(async (db) => {
      await db.execAsync('PRAGMA journal_mode = WAL')
      await migrate(db)
      return db
    })
  }
  return dbPromise
}
