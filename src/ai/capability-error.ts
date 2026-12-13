/**
 * The five failure shapes docs/ai-layer.md's Errors section calls out for a
 * real capability call (distinct from key verification's KeyVerification,
 * which only ever runs once against a free metadata endpoint). Every
 * provider's request helper throws one of these; UI entry points switch on
 * `reason` to show the right message instead of a generic failure.
 */
export class CapabilityError extends Error {
  constructor(
    public reason: 'refusal' | 'no-billing' | 'rate-limit' | 'network' | 'schema',
    message: string
  ) {
    super(message)
    this.name = 'CapabilityError'
  }
}

/** Same error-body shape every provider uses for its own non-2xx responses -- see verify-key.ts's identical helper. */
export function extractProviderErrorMessage(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined
  const error = (body as Record<string, unknown>).error
  if (typeof error === 'object' && error !== null) {
    const message = (error as Record<string, unknown>).message
    if (typeof message === 'string') return message
  }
  return undefined
}

/** Classifies a non-ok HTTP response from a real capability call (not key verification -- see verify-key.ts for that one). */
export async function classifyCapabilityHttpError(res: Response, providerName: string): Promise<CapabilityError> {
  let body: unknown
  try {
    body = await res.json()
  } catch {
    body = undefined
  }
  const providerMessage = extractProviderErrorMessage(body)

  if (res.status === 429) {
    return new CapabilityError('rate-limit', providerMessage ?? `${providerName} rate limit reached. Try again shortly.`)
  }
  if (res.status === 403) {
    return new CapabilityError(
      'no-billing',
      providerMessage ?? `${providerName} rejected this request -- check billing is set up on that account.`
    )
  }
  return new CapabilityError('network', providerMessage ?? `${providerName} request failed (HTTP ${res.status}).`)
}
