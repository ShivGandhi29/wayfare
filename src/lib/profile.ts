import { supabase } from './supabase'

/**
 * Every signed-in user needs a row in `profiles` -- trips.owner_id and the
 * friends/sharing tables both reference it, and nothing creates it
 * automatically on sign-up (Supabase only creates the auth.users row).
 * Upsert is safe to call on every session change: it's a no-op once the row
 * already exists, and profile_self's RLS policy already lets a user write
 * their own row.
 */
export async function ensureProfile(userId: string) {
  const { error } = await supabase.from('profiles').upsert({ id: userId }, { onConflict: 'id', ignoreDuplicates: true })
  if (error) {
    console.warn('ensureProfile failed:', error.message)
  }
}
