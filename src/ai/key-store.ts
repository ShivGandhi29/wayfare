import * as SecureStore from 'expo-secure-store'

import type { AiProviderId } from './types'

/**
 * Native (iOS/Android) key storage -- Keychain/Keystore via expo-secure-store,
 * confirmed against the current docs (docs.expo.dev/versions/v58.0.0/sdk/
 * securestore) to have no web implementation, which is why key-store.web.ts
 * exists as a separate file behind the same import path (Metro picks
 * whichever matches the build target, same convention as design/date-field).
 *
 * One entry per provider plus one more for which provider is active, so
 * switching providers in Settings never requires re-pasting a key that's
 * already been verified once -- see docs/ai-layer.md's key storage table.
 */
const ACTIVE_PROVIDER_KEY = 'wayfare.ai.activeProvider'

function keyForProvider(provider: AiProviderId): string {
  return `wayfare.ai.key.${provider}`
}

export async function getStoredKey(provider: AiProviderId): Promise<string | null> {
  return SecureStore.getItemAsync(keyForProvider(provider))
}

// `remember` only means something on key-store.web.ts (persist to
// localStorage vs. in-memory only) -- Keychain/Keystore storage here is
// already durable, so native ignores it.
export async function setStoredKey(provider: AiProviderId, apiKey: string, _remember?: boolean): Promise<void> {
  await SecureStore.setItemAsync(keyForProvider(provider), apiKey)
}

export async function deleteStoredKey(provider: AiProviderId): Promise<void> {
  await SecureStore.deleteItemAsync(keyForProvider(provider))
}

export async function getActiveProviderId(): Promise<AiProviderId | null> {
  const value = await SecureStore.getItemAsync(ACTIVE_PROVIDER_KEY)
  return value === 'claude' || value === 'openai' || value === 'gemini' ? value : null
}

export async function setActiveProviderId(provider: AiProviderId | null): Promise<void> {
  if (provider) {
    await SecureStore.setItemAsync(ACTIVE_PROVIDER_KEY, provider)
  } else {
    await SecureStore.deleteItemAsync(ACTIVE_PROVIDER_KEY)
  }
}
