import { useState } from 'react'
import { ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'

import { useAiProvider } from '@/ai/registry'
import { CapabilityError } from '@/ai/capability-error'
import { Button } from '@/design/button'
import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { radius, spacing } from '@/design/tokens'

export default function AskTrip() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { colors } = useAppTheme()
  const { provider } = useAiProvider()

  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function ask() {
    const trimmed = question.trim()
    if (!trimmed || !id) return
    setError(null)
    setAnswer(null)
    setAsking(true)
    try {
      // Not streamed yet -- onDelta fires once with the full answer. See
      // claude/index.ts's askTrip comment for why.
      const text = await provider.askTrip({ question: trimmed, ctx: { tripId: id } }, setAnswer)
      setAnswer(text)
    } catch (e) {
      setError(e instanceof CapabilityError ? e.message : 'Could not get an answer. Try again in a moment.')
    } finally {
      setAsking(false)
    }
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
      <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps='handled'>
        <View style={styles.header}>
          <Text variant='bodyMedium' size='label' color={colors.soft} onPress={() => router.back()} style={{ padding: spacing.sm }}>
            ← Trip
          </Text>
        </View>

        <View style={styles.titleBlock}>
          <Text variant='display' size='h2'>
            Ask Wayfare
          </Text>
          <Text size='small' color={colors.soft} style={{ marginTop: spacing.xs }}>
            Ask anything about this trip -- it only knows what&apos;s on your days and places.
          </Text>
        </View>

        <TextInput
          value={question}
          onChangeText={setQuestion}
          placeholder='e.g. What do we have planned in Kyoto?'
          placeholderTextColor={colors.soft}
          multiline
          style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
        />

        <Button title='Ask' onPress={ask} loading={asking} disabled={!question.trim()} style={{ marginTop: spacing.sm, alignSelf: 'flex-start' }} />

        {error ? (
          <Text color={colors.blocker} size='small' style={{ marginTop: spacing.md }}>
            {error}
          </Text>
        ) : null}

        {answer ? (
          <View style={[styles.answerCard, { borderColor: colors.line }]}>
            <Text size='body'>{answer}</Text>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: spacing.md, paddingTop: spacing.lg },
  titleBlock: { paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  input: {
    minHeight: 80,
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    fontSize: 16,
    textAlignVertical: 'top',
  },
  answerCard: { marginTop: spacing.lg, padding: spacing.md, borderWidth: 1, borderRadius: radius.card },
})
