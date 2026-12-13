import { useCallback, useState } from 'react'
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useFocusEffect } from 'expo-router'

import { getActiveProviderId, getStoredKey } from '@/ai/key-store'
import { removeProviderKey, saveVerifiedKey, setActiveProvider, turnAiOff } from '@/ai/registry'
import type { AiProviderId } from '@/ai/types'
import { Button } from '@/design/button'
import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { minTouchTarget, radius, spacing } from '@/design/tokens'

/**
 * Copy and URLs lifted from docs/ai-layer.md's "Getting a key, by provider"
 * section -- verified against each provider's own current docs this
 * session (Anthropic's console has already moved once, from
 * console.anthropic.com to platform.claude.com, so these are worth
 * reverifying again before shipping if much time passes).
 */
const PROVIDERS: {
  id: AiProviderId
  name: string
  tagline: string
  url: string
  steps: string[]
}[] = [
  {
    id: 'gemini',
    name: 'Gemini',
    tagline: 'Free tier, no card needed -- a Google account is all it takes.',
    url: 'https://aistudio.google.com/apikey',
    steps: [
      'Open aistudio.google.com/apikey -- the button below does it for you.',
      'Sign in with your Google account.',
      'Accept the terms if asked. Google creates a project and a key for you automatically.',
      'Copy the key and paste it below.',
    ],
  },
  {
    id: 'claude',
    name: 'Claude',
    tagline: 'Needs a payment method on file with Anthropic before a key works.',
    url: 'https://platform.claude.com',
    steps: [
      'Open platform.claude.com -- the button below does it for you.',
      'Sign up, or sign in if you already have a Claude Console account (separate from a claude.ai login).',
      'Go to the API Keys page and click Create key. Give it any name.',
      "Copy the key immediately -- the console only shows it once -- and paste it below.",
    ],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    tagline: 'Needs a payment method on file with OpenAI before a key works.',
    url: 'https://platform.openai.com/api-keys',
    steps: [
      'Open platform.openai.com/api-keys -- the button below does it for you.',
      'Sign up, or sign in if you already have an OpenAI platform account (separate from a ChatGPT login).',
      'Under Billing, add a payment method -- the key will not work until you do.',
      'Back on the API keys page, click Create new secret key. Give it any name.',
      'Copy the key immediately -- it is shown only once -- and paste it below.',
    ],
  },
]

type ProviderStatus = { hasKey: boolean }

export default function ProviderPicker() {
  const { colors } = useAppTheme()
  const [expanded, setExpanded] = useState<AiProviderId | null>(null)
  const [activeId, setActiveId] = useState<AiProviderId | null>(null)
  const [status, setStatus] = useState<Record<AiProviderId, ProviderStatus>>({
    gemini: { hasKey: false },
    claude: { hasKey: false },
    openai: { hasKey: false },
  })

  const load = useCallback(async () => {
    const active = await getActiveProviderId()
    setActiveId(active)
    const next: Record<AiProviderId, ProviderStatus> = { gemini: { hasKey: false }, claude: { hasKey: false }, openai: { hasKey: false } }
    for (const provider of PROVIDERS) {
      next[provider.id] = { hasKey: (await getStoredKey(provider.id)) !== null }
    }
    setStatus(next)
  }, [])

  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  async function activate(id: AiProviderId) {
    await setActiveProvider(id)
    setActiveId(id)
  }

  async function remove(id: AiProviderId) {
    await removeProviderKey(id)
    await load()
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
      <ScrollView contentContainerStyle={styles.list}>
        <View style={styles.header}>
          <Text
            variant='bodyMedium'
            size='label'
            color={colors.soft}
            onPress={() => router.back()}
            style={{ padding: spacing.sm }}
          >
            ← Settings
          </Text>
        </View>

        <View style={styles.titleBlock}>
          <Text variant='display' size='h2'>
            AI provider
          </Text>
          <Text size='small' color={colors.soft}>
            Pick one, paste your own key. You pay that provider directly -- the key never reaches our servers.
          </Text>
        </View>

        {PROVIDERS.map((provider) => (
          <ProviderCard
            key={provider.id}
            provider={provider}
            hasKey={status[provider.id].hasKey}
            isActive={activeId === provider.id}
            expanded={expanded === provider.id}
            onToggleExpand={() => setExpanded(expanded === provider.id ? null : provider.id)}
            onSaved={async () => {
              setExpanded(null)
              await load()
            }}
            onActivate={() => activate(provider.id)}
            onRemove={() => remove(provider.id)}
          />
        ))}

        {activeId ? (
          <Text
            size='small'
            color={colors.soft}
            onPress={async () => {
              await turnAiOff()
              setActiveId(null)
            }}
            style={{ padding: spacing.lg, textAlign: 'center' }}
          >
            Turn AI off
          </Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  )
}

function ProviderCard({
  provider,
  hasKey,
  isActive,
  expanded,
  onToggleExpand,
  onSaved,
  onActivate,
  onRemove,
}: {
  provider: (typeof PROVIDERS)[number]
  hasKey: boolean
  isActive: boolean
  expanded: boolean
  onToggleExpand: () => void
  onSaved: () => void
  onActivate: () => void
  onRemove: () => void
}) {
  const { colors } = useAppTheme()
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [remember, setRemember] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function verifyAndSave() {
    const trimmed = apiKey.trim()
    if (!trimmed) return
    setError(null)
    setVerifying(true)
    try {
      const result = await saveVerifiedKey(provider.id, trimmed, remember)
      if (result.ok) {
        setApiKey('')
        onSaved()
      } else {
        setError(result.message)
      }
    } finally {
      setVerifying(false)
    }
  }

  return (
    <View style={[styles.card, { borderColor: colors.line }]}>
      <Pressable accessibilityRole='button' onPress={onToggleExpand} style={styles.cardHeader}>
        <View style={{ flex: 1 }}>
          <Text variant='bodySemibold' size='body'>
            {provider.name}
          </Text>
          <Text size='small' color={colors.soft}>
            {hasKey ? (isActive ? 'Verified ✓ · active' : 'Verified ✓') : provider.tagline}
          </Text>
        </View>
      </Pressable>

      {hasKey ? (
        <View style={styles.cardActions}>
          {!isActive ? <Button title='Set as active' variant='ghost' onPress={onActivate} /> : null}
          <Button title='Remove key' variant='ghost' onPress={onRemove} />
        </View>
      ) : null}

      {expanded ? (
        <View style={{ marginTop: spacing.sm }}>
          {provider.steps.map((step, i) => (
            <Text key={i} size='small' color={colors.soft} style={{ marginBottom: spacing.xs }}>
              {i + 1}. {step}
            </Text>
          ))}
          <Button
            title={`Open ${provider.name} signup page`}
            variant='ghost'
            onPress={() => Linking.openURL(provider.url)}
            style={{ marginVertical: spacing.sm, alignSelf: 'flex-start' }}
          />

          <View style={styles.keyRow}>
            <TextInput
              value={apiKey}
              onChangeText={setApiKey}
              placeholder='Paste your API key'
              placeholderTextColor={colors.soft}
              secureTextEntry={!showKey}
              autoCapitalize='none'
              autoCorrect={false}
              style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
            />
            <Pressable
              accessibilityRole='button'
              accessibilityLabel={showKey ? 'Hide key' : 'Show key'}
              onPress={() => setShowKey((v) => !v)}
              style={styles.showToggle}
            >
              <Text size='small' color={colors.soft}>
                {showKey ? 'Hide' : 'Show'}
              </Text>
            </Pressable>
          </View>

          {Platform.OS === 'web' ? (
            <View style={styles.rememberRow}>
              <Switch value={remember} onValueChange={setRemember} />
              <Text size='small' color={colors.soft} style={{ flex: 1, marginLeft: spacing.sm }}>
                Remember this key on this device. It will be stored in this browser&apos;s local storage, readable by
                anything with access to this browser profile.
              </Text>
            </View>
          ) : null}

          <Button
            title='Verify & save'
            onPress={verifyAndSave}
            loading={verifying}
            disabled={!apiKey.trim()}
            style={{ marginTop: spacing.sm, alignSelf: 'flex-start' }}
          />

          {error ? (
            <Text color={colors.blocker} size='small' style={{ marginTop: spacing.sm }}>
              {error}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: spacing.md, paddingTop: spacing.lg },
  titleBlock: { paddingHorizontal: spacing.lg, marginBottom: spacing.md, gap: 4 },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  card: { padding: spacing.md, borderWidth: 1, borderRadius: radius.panel, marginBottom: spacing.sm },
  cardHeader: { flexDirection: 'row', alignItems: 'center', minHeight: minTouchTarget },
  cardActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  keyRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  input: {
    flex: 1,
    minHeight: minTouchTarget,
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
    fontSize: 16,
  },
  showToggle: { minHeight: minTouchTarget, justifyContent: 'center', paddingHorizontal: spacing.sm },
  rememberRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: spacing.sm },
})
