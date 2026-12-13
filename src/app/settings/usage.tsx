import { useCallback, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useFocusEffect } from 'expo-router'

import { getUsageSummary, type UsageSummaryRow } from '@/ai/usage-log'
import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { radius, spacing } from '@/design/tokens'

const PROVIDER_NAMES: Record<string, string> = {
  claude: 'Claude',
  openai: 'OpenAI',
  gemini: 'Gemini',
}

export default function Usage() {
  const { colors } = useAppTheme()
  const [rows, setRows] = useState<UsageSummaryRow[]>([])

  useFocusEffect(
    useCallback(() => {
      getUsageSummary().then(setRows)
    }, [])
  )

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
            Usage
          </Text>
          <Text size='small' color={colors.soft}>
            Tracked on this device only -- nothing here is sent to our servers, and it resets if you clear the app or
            switch devices.
          </Text>
        </View>

        {rows.length === 0 ? (
          <Text color={colors.soft} style={{ padding: spacing.lg, textAlign: 'center' }}>
            No AI calls yet.
          </Text>
        ) : (
          <View style={{ gap: spacing.sm }}>
            {rows.map((row) => (
              <View key={`${row.provider}-${row.capability}-${row.month}`} style={[styles.row, { borderColor: colors.line }]}>
                <Text variant='bodyMedium' size='body'>
                  {PROVIDER_NAMES[row.provider] ?? row.provider} · {row.capability}
                </Text>
                <Text size='small' color={colors.soft}>
                  {row.month} · {row.calls} call{row.calls === 1 ? '' : 's'} · {row.input_tokens + row.output_tokens}{' '}
                  tokens · ${row.estimated_cost_usd.toFixed(2)}
                </Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: spacing.md, paddingTop: spacing.lg },
  titleBlock: { paddingHorizontal: spacing.lg, marginBottom: spacing.md, gap: 4 },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  row: { padding: spacing.md, borderWidth: 1, borderRadius: radius.card, gap: spacing.hairline },
})
