import { resolveLocalUrl, supabase } from './supabase'

/**
 * Dev-only, local-stack-only, native-only shortcuts for signing in without
 * hand-copying an OTP code out of an email every time. None of this is
 * reachable against a hosted project: there's no Mailpit there, and the UI
 * that calls these functions is gated by isLocalDevStack() before it ever
 * renders. Native-only because Mailpit's API has no CORS headers -- a
 * browser blocks the cross-origin fetch outright (confirmed: curl reaches
 * it fine, the exact same request from a web build fails with a generic
 * "Failed to fetch"), while React Native's networking layer on iOS/Android
 * doesn't apply CORS at all, so the identical call just works there.
 */

export const DEV_TEST_ACCOUNTS = ['dev-alice@wayfare.test', 'dev-bob@wayfare.test', 'dev-carol@wayfare.test']

export function isLocalDevStack() {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? ''
  return /127\.0\.0\.1|10\.0\.2\.2|localhost/.test(url)
}

function mailpitSearchUrl(email: string) {
  const supabaseUrl = resolveLocalUrl(process.env.EXPO_PUBLIC_SUPABASE_URL ?? '')
  // Mailpit runs as part of the same local stack, on port 54424 instead of
  // the API's 54421 -- same host either way, so swapping the port is all
  // that's needed once resolveLocalUrl has already handled the Android
  // 10.0.2.2 rewrite the exact same way the Supabase client does.
  const mailpitOrigin = supabaseUrl.replace(/:\d+$/, ':54424')
  return `${mailpitOrigin}/api/v1/search?query=${encodeURIComponent('to:' + email)}`
}

async function fetchLatestCode(email: string): Promise<string | null> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await fetch(mailpitSearchUrl(email)).catch(() => null)
    if (res?.ok) {
      const data = await res.json()
      const snippet: string | undefined = data.messages?.[0]?.Snippet
      const match = snippet?.match(/code:\s*(\d{6})/)
      if (match) return match[1]
    }
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
  return null
}

/** Sends a real OTP to a seeded test account, reads it straight out of Mailpit, and verifies it -- same two real API calls the sign-in screen makes, just without a human in between. */
export async function devQuickSignIn(email: string) {
  const { error: sendError } = await supabase.auth.signInWithOtp({ email })
  if (sendError) throw sendError

  const code = await fetchLatestCode(email)
  if (!code) {
    throw new Error(`No code arrived for ${email} in Mailpit within 3.2s -- is the local Supabase stack running?`)
  }

  const { error: verifyError } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' })
  if (verifyError) throw verifyError
}
