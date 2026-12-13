import { router } from 'expo-router'
import { StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { useAiProvider } from '@/ai/registry'
import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { radius, spacing } from '@/design/tokens'

const PROVIDER_NAMES: Record<string, string> = {
  claude: 'Claude',
  openai: 'OpenAI',
  gemini: 'Gemini',
}

export default function Settings() {
  const { colors } = useAppTheme()
  const { provider, loading } = useAiProvider()

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
      <View style={styles.header}>
        <Text
          variant='bodyMedium'
          size='label'
          color={colors.soft}
          onPress={() => router.back()}
          style={{ padding: spacing.sm }}
        >
          ← Trips
        </Text>
      </View>

      <View style={styles.titleBlock}>
        <Text variant='display' size='h2'>
          Settings
        </Text>
      </View>

      <View style={[styles.panel, { borderColor: colors.line }]}>
        <Text variant='bodyMedium' size='label' style={{ marginBottom: spacing.xs }}>
          AI
        </Text>
        <Text color={colors.soft} style={{ marginBottom: spacing.sm }}>
          {loading
            ? 'Checking…'
            : provider.id === 'none'
              ? 'AI is off. The planner works fully by hand either way.'
              : `Using ${PROVIDER_NAMES[provider.id]}. Your key never reaches our servers.`}
        </Text>
        <Text
          variant='bodyMedium'
          size='small'
          color={colors.red}
          onPress={() => router.push('/settings/provider')}
          style={{ padding: spacing.sm }}
        >
          {provider.id === 'none' ? 'Set up a provider' : 'Change provider'}
        </Text>
      </View>

      <View style={[styles.panel, { borderColor: colors.line }]}>
        <Text variant='bodyMedium' size='label' style={{ marginBottom: spacing.xs }}>
          Usage
        </Text>
        <Text color={colors.soft} style={{ marginBottom: spacing.sm }}>
          What AI calls have cost so far, by provider and month.
        </Text>
        <Text
          variant='bodyMedium'
          size='small'
          color={colors.red}
          onPress={() => router.push('/settings/usage')}
          style={{ padding: spacing.sm }}
        >
          View usage
        </Text>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: spacing.md, paddingTop: spacing.lg },
  titleBlock: { paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  panel: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: radius.panel,
  },
})
