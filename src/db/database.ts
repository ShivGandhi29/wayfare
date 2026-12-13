import * as SQLite from 'expo-sqlite'

import { migrate } from './schema'

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null

/**
 * The local SQLite connection, opened once and reused everywhere. Local is
 * the source of truth for every screen -- this is never behind a loading
 * spinner the way a network call is, it just runs the migration the first
 * time anything in the app asks for it.
 *
 * Web only, confirmed by testing: expo-sqlite's wasm build backs this with
 * an OPFS sync access handle, which the spec allows only one of per file at
 * a time. Reloading the page (a real browser refresh, not an in-app route
 * change) shortly after a write can throw "Access Handles cannot be
 * created..." if the previous page's worker hasn't released its handle
 * before the new one opens -- a transient race, not data loss or a broken
 * database; a second reload clears it. Doesn't exist on native, which never
 * goes through OPFS at all.
 */
// expo-sqlite's web (wasm/OPFS) build can't safely handle two genuinely
// overlapping calls against the same connection -- interleaved statements
// there throw a generic, message-sniff-proof "Error finalizing statement"
// instead of a real SQL error. It's reachable in normal use: a trip date
// change triggers both an explicit screen reload and a separate
// version-bump-triggered one, and nothing stops both from reaching this
// connection before either finishes. Native (JSI) SQLite doesn't share
// this limitation, but queueing every call through here is free and
// correct on every platform, so wrapping it here means every caller gets
// it for free without needing to know about it.
const SERIALIZED_METHODS = ['execAsync', 'runAsync', 'getFirstAsync', 'getAllAsync'] as const

function serializeDb(db: SQLite.SQLiteDatabase): SQLite.SQLiteDatabase {
  let queue: Promise<unknown> = Promise.resolve()
  return new Proxy(db, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver)
      if (typeof value !== 'function' || !SERIALIZED_METHODS.includes(prop as (typeof SERIALIZED_METHODS)[number])) {
        return typeof value === 'function' ? value.bind(target) : value
      }
      const bound = value.bind(target) as (...args: unknown[]) => Promise<unknown>
      return (...args: unknown[]) => {
        const result = queue.then(() => bound(...args))
        queue = result.then(
          () => undefined,
          () => undefined
        )
        return result
      }
    },
  })
}

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync('wayfare.db').then(async (db) => {
      await db.execAsync('PRAGMA journal_mode = WAL')
      await migrate(db)
      return serializeDb(db)
    })
  }
  return dbPromise
}
