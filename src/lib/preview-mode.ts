import AsyncStorage from '@react-native-async-storage/async-storage'

/**
 * Lets a screen be exercised with zero backend involvement -- no local
 * Supabase stack, no network at all. `src/lib/auth-context.tsx` reads this
 * to hand out a fake session instead of calling real Supabase auth, and
 * `src/db/mutation-queue.ts` reads it to skip queuing writes that could
 * never actually flush anywhere. Dev-only by construction: gated on
 * `__DEV__`, which is `false` in any release build, so this can't ship.
 */
const STORAGE_KEY = 'wayfare.previewMode'

/** A fixed, obviously-fake id -- stable across a preview session, never a real auth.users row. */
export const PREVIEW_USER_ID = '00000000-0000-0000-0000-000000000000'

let cached = false

/**
 * Synchronous on purpose: src/db/mutation-queue.ts calls this on every
 * write and can't await a storage read there without slowing down the one
 * thing this whole app is built to make instant. loadPreviewMode() below
 * is what actually populates the cache, once, at startup.
 */
export function isPreviewMode(): boolean {
  return __DEV__ && cached
}

export async function loadPreviewMode(): Promise<boolean> {
  if (!__DEV__) return false
  cached = (await AsyncStorage.getItem(STORAGE_KEY)) === 'true'
  return cached
}

export async function setPreviewMode(enabled: boolean): Promise<void> {
  cached = enabled
  if (enabled) {
    await AsyncStorage.setItem(STORAGE_KEY, 'true')
  } else {
    await AsyncStorage.removeItem(STORAGE_KEY)
  }
}
