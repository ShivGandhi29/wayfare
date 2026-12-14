import { useState } from 'react'
import { Ionicons } from '@expo/vector-icons'
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native'
import { router } from 'expo-router'

import { useAiProvider } from '@/ai/registry'

import { AiConnectPrompt } from './ai-connect-prompt'
import { Button } from './button'
import { Text } from './text'
import { useAppTheme } from './theme'
import { minTouchTarget, radius, spacing } from './tokens'

const SUGGESTIONS = ["What's still unplanned?", "What's free this week?", 'Suggest a relaxed afternoon']

type Props = { tripId: string }

/**
 * The floating "Ask Wayfare" entry point, shared across every screen of a
 * trip (rendered once in trip/[id]/_layout.tsx, not per-screen) so it stays
 * pinned no matter which tab or pushed screen is open. Always visible, even
 * with no AI provider connected -- tapping it then explains why instead of
 * doing nothing or silently hiding the capability (see AiConnectPrompt).
 * Once connected, tapping it opens a compose sheet rather than jumping
 * straight to the ask screen -- the suggested-question chips here are meant
 * to get someone asking faster than typing from scratch. The actual
 * question+answer exchange still happens on ask.tsx; this sheet only hands
 * it a question (typed or picked) and opens it.
 */
export function AskWayfareButton({ tripId }: Props) {
  const { colors } = useAppTheme()
  const { provider } = useAiProvider()
  const ready = provider.available && provider.supports('askTrip')

  const [visible, setVisible] = useState(false)
  const [connectVisible, setConnectVisible] = useState(false)
  const [question, setQuestion] = useState('')

  function close() {
    setVisible(false)
    setQuestion('')
  }

  function submit() {
    const trimmed = question.trim()
    if (!trimmed) return
    setVisible(false)
    setQuestion('')
    router.push({ pathname: '/trip/[id]/ask', params: { id: tripId, q: trimmed } })
  }

  return (
    <>
      <Pressable
        accessibilityRole='button'
        accessibilityLabel='Ask Wayfare'
        onPress={() => (ready ? setVisible(true) : setConnectVisible(true))}
        style={[styles.askButton, { backgroundColor: colors.red }]}
      >
        <Ionicons name='sparkles' size={16} color='#fff' />
        <Text variant='bodySemibold' color='#fff' size='small'>
          Ask Wayfare
        </Text>
      </Pressable>

      <AiConnectPrompt visible={connectVisible} onClose={() => setConnectVisible(false)} feature='Ask Wayfare' />

      <Modal visible={visible} transparent animationType='slide' onRequestClose={close}>
        <KeyboardAvoidingView
          style={styles.modalRoot}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <Pressable style={styles.backdrop} accessibilityLabel='Close' onPress={close} />
          <View style={[styles.sheet, { backgroundColor: colors.bg }]}>
            <ScrollView keyboardShouldPersistTaps='handled' contentContainerStyle={styles.sheetContent}>
              <View style={styles.sheetHeader}>
                <Text variant='display' size='h3'>
                  Ask Wayfare
                </Text>
                <Pressable accessibilityRole='button' accessibilityLabel='Close' onPress={close} hitSlop={8}>
                  <Ionicons name='close' size={22} color={colors.soft} />
                </Pressable>
              </View>
              <Text size='small' color={colors.soft} style={{ marginTop: spacing.xs }}>
                Type your question in your own words. There&apos;s no special wording to get right.
              </Text>

              <Text variant='bodyMedium' size='label' style={{ marginTop: spacing.lg, marginBottom: spacing.xs }}>
                What do you need help with?
              </Text>
              <TextInput
                value={question}
                onChangeText={setQuestion}
                placeholder='e.g. What do we have planned in Kyoto?'
                placeholderTextColor={colors.soft}
                multiline
                autoFocus
                style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
              />

              <View style={styles.suggestions}>
                {SUGGESTIONS.map((suggestion) => (
                  <Pressable
                    key={suggestion}
                    accessibilityRole='button'
                    onPress={() => setQuestion(suggestion)}
                    style={[styles.suggestionChip, { borderColor: colors.line }]}
                  >
                    <Text size='small' style={{ textAlign: 'center' }}>
                      {suggestion}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <View style={styles.footer}>
                <Button title='Ask' onPress={submit} disabled={!question.trim()} style={{ flex: 1 }} />
                <Button title='Cancel' variant='ghost' onPress={close} style={{ flex: 1 }} />
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  )
}

const styles = StyleSheet.create({
  askButton: {
    position: 'absolute',
    right: spacing.lg,
    bottom: spacing.xl + 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    minHeight: minTouchTarget,
    borderRadius: radius.chip,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    borderTopLeftRadius: radius.panel,
    borderTopRightRadius: radius.panel,
    maxHeight: '85%',
  },
  sheetContent: { padding: spacing.lg },
  sheetHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  input: {
    minHeight: 80,
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    fontSize: 16,
    textAlignVertical: 'top',
  },
  suggestions: { marginTop: spacing.md, gap: spacing.sm },
  suggestionChip: {
    borderWidth: 1,
    borderRadius: radius.chip,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: minTouchTarget,
    justifyContent: 'center',
  },
  footer: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
})
