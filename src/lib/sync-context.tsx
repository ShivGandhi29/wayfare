import { createContext, type PropsWithChildren, useCallback, useContext, useEffect, useMemo, useState } from 'react'

import { getDb } from '@/db/database'
import { flushMutationQueue, getPendingMutationCount } from '@/db/mutation-queue'
import { onLocalChange } from '@/db/sync-events'
import { pullDestinations, pullTrips, subscribeDestinationsRealtime, subscribeTripsRealtime } from '@/db/sync'

import { useAuth } from './auth-context'
import { useIsOnline } from './connectivity'

type SyncStatus = 'synced' | 'pending' | 'offline'

type SyncContextValue = {
  status: SyncStatus
  pendingCount: number
  /** Bumps on every local-mirror change (pull, realtime, local write) so a screen knows when to re-read. */
  version: number
}

const SyncContext = createContext<SyncContextValue | null>(null)

export function SyncProvider({ children }: PropsWithChildren) {
  const { session, isPreview } = useAuth()
  const isOnline = useIsOnline()
  const userId = session?.user?.id
  const [pendingCount, setPendingCount] = useState(0)
  const [version, setVersion] = useState(0)

  const refreshPendingCount = useCallback(async () => {
    setPendingCount(await getPendingMutationCount())
  }, [])

  // Fires on every local-mirror change, whichever of the three things
  // caused it: a pull, a realtime apply, or this device's own fresh write.
  // Bump version immediately so a screen re-reads right away, then try a
  // flush -- this is what actually implements "the next new mutation" as a
  // flush trigger, not just a pending-count refresh. flushMutationQueue is
  // a cheap no-op the instant it's called with nothing queued, so firing
  // it this liberally costs nothing on the common path.
  const onChange = useCallback(() => {
    setVersion((v) => v + 1)
    flushMutationQueue().then(refreshPendingCount)
  }, [refreshPendingCount])

  // One-time setup per signed-in session: open the local DB, subscribe to
  // realtime, then pull everything this user can read -- pullTrips' own
  // notifyLocalChange() is what triggers the first flush attempt above,
  // picking up anything left queued from a previous session.
  //
  // None of this runs in preview mode -- there's no real session for
  // Supabase to accept and nothing to pull or subscribe to. The local DB
  // still works fine without it: every query/mutation opens it lazily on
  // its own (see src/db/database.ts), so screens keep working purely off
  // whatever's in local SQLite, with zero backend contact.
  useEffect(() => {
    if (!userId || isPreview) return

    const unsubscribeLocal = onLocalChange(onChange)
    const unsubscribeRealtime = subscribeTripsRealtime()

    getDb().then(() => pullTrips())

    return () => {
      unsubscribeLocal()
      unsubscribeRealtime()
    }
  }, [userId, isPreview, onChange])

  // The other flush trigger: connectivity coming back after a stretch
  // offline. No local-mirror change happens at that moment, so onChange
  // above never fires on its own -- this is the one place that has to
  // watch for it directly.
  useEffect(() => {
    if (!isOnline || !userId || isPreview) return
    flushMutationQueue().then(refreshPendingCount)
  }, [isOnline, userId, isPreview, refreshPendingCount])

  // Preview mode is never "offline" or "pending" -- there's nothing queued
  // (enqueueMutation no-ops, see src/db/mutation-queue.ts) and nothing to
  // reconnect to, so the indicator should just stay out of the way.
  const status: SyncStatus = isPreview ? 'synced' : !isOnline ? 'offline' : pendingCount > 0 ? 'pending' : 'synced'

  const value = useMemo(() => ({ status, pendingCount, version }), [status, pendingCount, version])

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>
}

export function useSync() {
  const ctx = useContext(SyncContext)
  if (!ctx) {
    throw new Error('useSync must be used within a SyncProvider')
  }
  return ctx
}

/**
 * The trip-scoped counterpart to SyncProvider's own trips-wide setup.
 * `trips` syncs for the whole signed-in session because the trips list
 * needs it everywhere; per-trip tables like `destinations` only matter
 * while a trip screen is actually open, so each one gets pulled and
 * subscribed here instead, torn down on unmount. Local writes and the
 * pending-count/status indicator stay global either way -- notifyLocalChange
 * is one shared bus regardless of which table changed.
 */
export function useTripSync(tripId: string | undefined) {
  const { isPreview } = useAuth()

  useEffect(() => {
    if (!tripId || isPreview) return

    const unsubscribeRealtime = subscribeDestinationsRealtime(tripId)
    pullDestinations(tripId)

    return () => unsubscribeRealtime()
  }, [tripId, isPreview])
}
