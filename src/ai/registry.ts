import { useEffect, useState } from 'react'

import { createClaudeProvider, verifyClaudeKey } from './claude'
import { createGeminiProvider, verifyGeminiKey } from './gemini'
import { getActiveProviderId, getStoredKey, setActiveProviderId, setStoredKey, deleteStoredKey } from './key-store'
import { NullProvider } from './none'
import { createOpenAiProvider, verifyOpenAiKey } from './openai'
import type { AiProvider, AiProviderId, KeyVerification } from './types'

/**
 * Small local event bus, same shape as src/db/sync-events.ts's
 * onLocalChange/notifyLocalChange -- useAiProvider() below re-reads
 * whenever Settings changes which key is active or stored.
 */
type Listener = () => void
const listeners = new Set<Listener>()

function notifyProviderChange() {
  for (const listener of listeners) listener()
}

export function onProviderChange(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export async function getActiveProvider(): Promise<AiProvider> {
  const id = await getActiveProviderId()
  if (!id) return NullProvider

  const apiKey = await getStoredKey(id)
  if (!apiKey) return NullProvider

  if (id === 'claude') return createClaudeProvider(apiKey)
  if (id === 'openai') return createOpenAiProvider(apiKey)
  return createGeminiProvider(apiKey)
}

/** Reads straight from the local provider registry -- never waits on the network. */
export function useAiProvider(): { provider: AiProvider; loading: boolean } {
  const [provider, setProvider] = useState<AiProvider>(NullProvider)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false

    async function load() {
      const next = await getActiveProvider()
      if (!cancelled) {
        setProvider(next)
        setLoading(false)
      }
    }

    load()
    return onProviderChange(load)
  }, [])

  return { provider, loading }
}

export async function verifyProviderKey(provider: AiProviderId, apiKey: string): Promise<KeyVerification> {
  if (provider === 'claude') return verifyClaudeKey(apiKey)
  if (provider === 'openai') return verifyOpenAiKey(apiKey)
  return verifyGeminiKey(apiKey)
}

/**
 * Verifies, stores, and makes active in one step -- the common path from
 * the provider picker's paste-a-key form. Switching to a provider that's
 * already been verified once doesn't go through this; see setActiveProvider.
 */
export async function saveVerifiedKey(
  provider: AiProviderId,
  apiKey: string,
  remember?: boolean
): Promise<KeyVerification> {
  const result = await verifyProviderKey(provider, apiKey)
  if (!result.ok) return result

  await setStoredKey(provider, apiKey, remember)
  await setActiveProviderId(provider)
  notifyProviderChange()
  return result
}

/** Switches the active provider among ones that already have a stored, verified key -- no re-paste needed. */
export async function setActiveProvider(provider: AiProviderId): Promise<void> {
  await setActiveProviderId(provider)
  notifyProviderChange()
}

export async function removeProviderKey(provider: AiProviderId): Promise<void> {
  await deleteStoredKey(provider)
  const active = await getActiveProviderId()
  if (active === provider) {
    await setActiveProviderId(null)
  }
  notifyProviderChange()
}

export async function turnAiOff(): Promise<void> {
  await setActiveProviderId(null)
  notifyProviderChange()
}
