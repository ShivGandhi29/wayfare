import 'react-native-url-polyfill/auto'

import AsyncStorage from '@react-native-async-storage/async-storage'
import { createClient } from '@supabase/supabase-js'
import Constants from 'expo-constants'
import * as Device from 'expo-device'
import { Platform } from 'react-native'

const rawSupabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY

if (!rawSupabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY. Copy .env.example to .env and fill them in.'
  )
}

/**
 * Rewrites a loopback host for whichever device is actually asking.
 *
 * "127.0.0.1" means a different thing depending on who's running the app:
 * - Web and iOS Simulator share the host Mac's own network stack, so plain
 *   127.0.0.1 already reaches it. No rewrite needed.
 * - The Android emulator has its own loopback; the host Mac is reachable
 *   there only via the special alias 10.0.2.2.
 * - A real device (phone or tablet on the same Wi-Fi, iOS or Android) has
 *   no loopback relationship to the Mac at all -- 127.0.0.1 from a real
 *   device means the device itself, so the OTP request (or any other call)
 *   just goes nowhere, silently, with no error pointing at the real cause.
 *   The fix there is the Mac's actual LAN IP, which `expo-constants` already
 *   knows at dev time: it's the same host Metro itself is being reached on
 *   (`Constants.expoConfig.hostUri`, e.g. "192.168.1.241:8081" -- the host
 *   part, not Metro's own port).
 *
 * `Device.isDevice` is how real hardware gets told apart from a simulator
 * or emulator; check it before the Android-specific branch; since it's
 * always `true` on web, Platform.OS === 'web' is handled first instead.
 *
 * Writing .env once as plain 127.0.0.1 and rewriting it here at runtime
 * means there's no per-platform value to remember to flip back -- the
 * exact mistake that broke this twice before this function existed.
 *
 * Only touches recognizable loopback hosts, so a real hosted project URL
 * (https://xxxx.supabase.co) passes through completely untouched.
 */
export function resolveLocalUrl(url: string): string {
  if (Platform.OS === 'web') return url
  if (!/\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(url)) return url

  if (Device.isDevice) {
    const lanHost = Constants.expoConfig?.hostUri?.split(':')[0]
    if (!lanHost) return url
    return url.replace(/\/\/(127\.0\.0\.1|localhost)(:|\/)/, `//${lanHost}$2`)
  }

  if (Platform.OS === 'android') {
    return url.replace(/\/\/(127\.0\.0\.1|localhost)(:|\/)/, '//10.0.2.2$2')
  }

  return url
}

const supabaseUrl = resolveLocalUrl(rawSupabaseUrl)

// The anon key is safe to ship in the client bundle by design — it identifies
// the project, it doesn't authorize anything by itself. RLS is what actually
// decides who can read or write what. Never put the service_role key here.
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
})
