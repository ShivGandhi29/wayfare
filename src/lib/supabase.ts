import 'react-native-url-polyfill/auto'

import AsyncStorage from '@react-native-async-storage/async-storage'
import { createClient } from '@supabase/supabase-js'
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
 * "127.0.0.1" means three different things depending on who's running the
 * app: the Mac itself (web, iOS Simulator — both share the host's network
 * stack) or the Android emulator's own loopback, which is NOT the host Mac
 * — that needs the special alias 10.0.2.2 instead. Writing .env once as
 * plain 127.0.0.1 and rewriting it here at runtime means there's no
 * per-platform value to remember to flip back — the exact mistake that
 * broke this twice before this function existed.
 *
 * Only touches recognizable loopback hosts, so a real hosted project URL
 * (https://xxxx.supabase.co) passes through completely untouched.
 */
export function resolveLocalUrl(url: string): string {
  if (Platform.OS !== 'android') return url
  return url.replace(/\/\/(127\.0\.0\.1|localhost)(:|\/)/, '//10.0.2.2$2')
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
