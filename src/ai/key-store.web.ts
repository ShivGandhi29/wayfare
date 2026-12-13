import type { AiProviderId } from './types'

/**
 * Web has no expo-secure-store implementation (confirmed against the
 * current docs -- see key-store.ts's comment), so keys live in memory for
 * the session by default. A key only reaches localStorage if the user
 * explicitly opts in on that paste (the Settings screen's "remember this
 * key on this device" toggle, default off) -- never a silent fallback.
 */
const ACTIVE_PROVIDER_KEY = 'wayfare.ai.activeProvider'

function storageKeyForProvider(provider: AiProviderId): string {
  return `wayfare.ai.key.${provider}`
}

const memoryKeys = new Map<AiProviderId, string>()
let memoryActiveProvider: AiProviderId | null = null

export async function getStoredKey(provider: AiProviderId): Promise<string | null> {
  const remembered = window.localStorage.getItem(storageKeyForProvider(provider))
  if (remembered !== null) return remembered
  return memoryKeys.get(provider) ?? null
}

export async function setStoredKey(provider: AiProviderId, apiKey: string, remember = false): Promise<void> {
  if (remember) {
    window.localStorage.setItem(storageKeyForProvider(provider), apiKey)
  } else {
    memoryKeys.set(provider, apiKey)
  }
}

export async function deleteStoredKey(provider: AiProviderId): Promise<void> {
  memoryKeys.delete(provider)
  window.localStorage.removeItem(storageKeyForProvider(provider))
}

export async function getActiveProviderId(): Promise<AiProviderId | null> {
  const remembered = window.localStorage.getItem(ACTIVE_PROVIDER_KEY)
  const value = remembered ?? memoryActiveProvider
  return value === 'claude' || value === 'openai' || value === 'gemini' ? value : null
}

export async function setActiveProviderId(provider: AiProviderId | null): Promise<void> {
  memoryActiveProvider = provider
  // Which provider is active isn't a secret the way a key is, so this is
  // always remembered across reloads regardless of the per-key toggle --
  // otherwise every page refresh would silently fall back to "AI is off".
  if (provider) {
    window.localStorage.setItem(ACTIVE_PROVIDER_KEY, provider)
  } else {
    window.localStorage.removeItem(ACTIVE_PROVIDER_KEY)
  }
}
