import type { KeyVerification } from './types'

/**
 * Every provider's error body shapes differ, but all three nest a
 * human-readable string somewhere under an `error` key -- this covers
 * Anthropic's {error:{message}}, OpenAI's {error:{message}} and Gemini's
 * {error:{message}} without assuming more structure than that.
 */
function extractErrorMessage(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined
  const error = (body as Record<string, unknown>).error
  if (typeof error === 'object' && error !== null) {
    const message = (error as Record<string, unknown>).message
    if (typeof message === 'string') return message
  }
  return undefined
}

/**
 * Shared classification for all three providers' "list models" verification
 * call. Request shape differs per provider (verifyClaudeKey etc. build the
 * fetch call), but turning the response into something the Settings UI can
 * show is the same everywhere.
 */
export async function classifyVerificationResponse(res: Response): Promise<KeyVerification> {
  if (res.ok) return { ok: true }

  let body: unknown
  try {
    body = await res.json()
  } catch {
    body = undefined
  }
  const providerMessage = extractErrorMessage(body)

  if (res.status === 401) {
    return { ok: false, reason: 'invalid', message: providerMessage ?? 'That key looks invalid.' }
  }
  if (res.status === 403 || res.status === 429) {
    return {
      ok: false,
      reason: 'no-billing',
      message: providerMessage ?? 'That key is valid but this account cannot make calls yet (check billing or rate limits).',
    }
  }
  return { ok: false, reason: 'network', message: providerMessage ?? `Verification failed (HTTP ${res.status}).` }
}
