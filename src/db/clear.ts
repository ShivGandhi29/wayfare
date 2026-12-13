import { getDb } from './database'

/**
 * Every trip-scoped local mirror table, in one place -- add a table here
 * the same day it gets a schema.ts block, or clearLocalData() below quietly
 * stops being complete the moment a new table joins.
 */
const TRIP_SCOPED_TABLES = ['trips', 'destinations', 'days', 'day_items', 'places']

/**
 * Wipes every trip-scoped local table plus the mutation queue. The local
 * mirror has no concept of "whose data this is" -- it's one shared SQLite
 * file regardless of which account is signed in, so switching accounts on
 * the same device (sign out and back in as someone else, or preview mode
 * toggled on top of a real session) without this would show the previous
 * account's trips to the next one, and would try to flush that account's
 * queued writes under the new session, which RLS correctly rejects since
 * the owner never matches. See useLocalIdentity in sync-context.tsx for
 * when this actually gets called.
 *
 * Anything still queued at this point is deliberately discarded, not
 * preserved for later: it belongs to a session that's going away, and
 * there's no safe way to flush it under a different signed-in identity.
 */
export async function clearLocalData(): Promise<void> {
  const db = await getDb()
  for (const table of TRIP_SCOPED_TABLES) {
    await db.runAsync(`DELETE FROM ${table}`)
  }
  await db.runAsync('DELETE FROM mutation_queue')
}
