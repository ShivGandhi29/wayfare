import AsyncStorage from '@react-native-async-storage/async-storage'
import { createContext, type PropsWithChildren, useCallback, useContext, useEffect, useMemo, useState } from 'react'

import { clearLocalData } from '@/db/clear'
import { getDb } from '@/db/database'
import { flushMutationQueue, getPendingMutationCount } from '@/db/mutation-queue'
import { onLocalChange } from '@/db/sync-events'
import {
  pullBookings,
  pullChecklistItems,
  pullDayItems,
  pullDays,
  pullDestinations,
  pullFlags,
  pullIdeas,
  pullPlaces,
  pullTrips,
  subscribeBookingsRealtime,
  subscribeChecklistItemsRealtime,
  subscribeDayItemsRealtime,
  subscribeDaysRealtime,
  subscribeDestinationsRealtime,
  subscribeFlagsRealtime,
  subscribeIdeasRealtime,
  subscribePlacesRealtime,
  subscribeTripsRealtime,
} from '@/db/sync'

import { useAuth } from './auth-context'
import { useIsOnline } from './connectivity'
import { PREVIEW_USER_ID } from './preview-mode'

/** Whoever the local mirror currently belongs to -- compared against on every identity change so a different account never inherits the previous one's cache. See src/db/clear.ts. */
const LAST_LOCAL_IDENTITY_KEY = 'wayfare.lastLocalIdentity'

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
  // Preview mode has its own fixed identity, distinct from any real user
  // id, so switching into or out of preview is itself an identity change --
  // the local cache gets cleared the same as switching between two real
  // accounts would, not silently left showing whichever was cached first.
  const effectiveUserId = isPreview ? PREVIEW_USER_ID : userId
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

  // One-time setup per signed-in identity: check whether the local mirror
  // still belongs to this identity (clearing it first if not -- see
  // src/db/clear.ts for why), then open the local DB, subscribe to
  // realtime, and pull everything this user can read. pullTrips' own
  // notifyLocalChange() is what triggers the first flush attempt above,
  // picking up anything left queued from a previous session under the
  // *same* identity.
  //
  // The identity check runs even in preview mode -- a device going from a
  // real session into preview, or back out of it, is exactly the kind of
  // switch that must not leave one identity's cached trips visible to the
  // other. Only the network half (realtime, pullTrips) skips preview, same
  // as before: there's no real session for Supabase to accept.
  useEffect(() => {
    if (!effectiveUserId) return

    let cancelled = false
    const unsubscribeLocal = onLocalChange(onChange)
    const unsubscribeRealtime = isPreview ? null : subscribeTripsRealtime()

    ;(async () => {
      const lastIdentity = await AsyncStorage.getItem(LAST_LOCAL_IDENTITY_KEY)
      if (cancelled) return

      if (lastIdentity && lastIdentity !== effectiveUserId) {
        await clearLocalData()
        onChange()
      }
      await AsyncStorage.setItem(LAST_LOCAL_IDENTITY_KEY, effectiveUserId)
      if (cancelled || isPreview) return

      await getDb()
      await pullTrips()
    })()

    return () => {
      cancelled = true
      unsubscribeLocal()
      unsubscribeRealtime?.()
    }
  }, [effectiveUserId, isPreview, onChange])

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

type TripRealtimeSubscription = {
  refCount: number
  unsubscribe: () => void
}

/**
 * Keyed by tripId, shared across every mounted screen scoped to that trip.
 * Supabase's realtime client throws ("cannot add `postgres_changes`
 * callbacks ... after `subscribe()`") if a second channel is opened under
 * the same topic name while the first is still subscribed -- and more than
 * one trip-scoped screen for the same trip (e.g. the trip overview and a
 * day detail screen) can easily be mounted at once, since Expo Router's
 * stack navigator keeps earlier screens mounted underneath newer ones
 * rather than tearing them down. Refcounting means the real subscribe only
 * happens once per tripId no matter how many screens call useTripSync for
 * it, and it only tears down once the last of them unmounts.
 */
const tripRealtimeSubscriptions = new Map<string, TripRealtimeSubscription>()

function acquireTripRealtime(tripId: string): () => void {
  const existing = tripRealtimeSubscriptions.get(tripId)
  if (existing) {
    existing.refCount += 1
  } else {
    const unsubscribeDestinations = subscribeDestinationsRealtime(tripId)
    const unsubscribeDays = subscribeDaysRealtime(tripId)
    const unsubscribeDayItems = subscribeDayItemsRealtime(tripId)
    const unsubscribePlaces = subscribePlacesRealtime(tripId)
    const unsubscribeChecklistItems = subscribeChecklistItemsRealtime(tripId)
    const unsubscribeBookings = subscribeBookingsRealtime(tripId)
    const unsubscribeIdeas = subscribeIdeasRealtime(tripId)
    const unsubscribeFlags = subscribeFlagsRealtime(tripId)
    tripRealtimeSubscriptions.set(tripId, {
      refCount: 1,
      unsubscribe: () => {
        unsubscribeDestinations()
        unsubscribeDays()
        unsubscribeDayItems()
        unsubscribePlaces()
        unsubscribeChecklistItems()
        unsubscribeBookings()
        unsubscribeIdeas()
        unsubscribeFlags()
      },
    })
  }

  let released = false
  return () => {
    if (released) return
    released = true
    const sub = tripRealtimeSubscriptions.get(tripId)
    if (!sub) return
    sub.refCount -= 1
    if (sub.refCount <= 0) {
      sub.unsubscribe()
      tripRealtimeSubscriptions.delete(tripId)
    }
  }
}

/**
 * The trip-scoped counterpart to SyncProvider's own trips-wide setup.
 * `trips` syncs for the whole signed-in session because the trips list
 * needs it everywhere; per-trip tables like `destinations` only matter
 * while a trip screen is actually open, so each one gets pulled and
 * subscribed here instead, torn down on unmount. Local writes and the
 * pending-count/status indicator stay global either way -- notifyLocalChange
 * is one shared bus regardless of which table changed.
 *
 * Pulls run on every mount regardless of the realtime refcount above --
 * they're one-shot reads with no shared resource to collide over, so
 * there's no harm (and some benefit, fresher data) in a second trip-scoped
 * screen re-pulling the same trip.
 */
export function useTripSync(tripId: string | undefined) {
  const { isPreview } = useAuth()

  useEffect(() => {
    if (!tripId || isPreview) return

    const release = acquireTripRealtime(tripId)
    pullDestinations(tripId)
    pullDays(tripId)
    pullDayItems(tripId)
    pullPlaces(tripId)
    pullChecklistItems(tripId)
    pullBookings(tripId)
    pullIdeas(tripId)
    pullFlags(tripId)

    return release
  }, [tripId, isPreview])
}
