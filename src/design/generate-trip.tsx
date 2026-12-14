import { useRef, useState, type ElementRef } from 'react'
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
import { CapabilityError } from '@/ai/capability-error'
import { materializeGeneratedTrip } from '@/ai/capabilities/generate-trip'
import { useAuth } from '@/lib/auth-context'

import { AiConnectPrompt } from './ai-connect-prompt'
import { Button } from './button'
import { Text } from './text'
import { useAppTheme } from './theme'
import { minTouchTarget, radius, spacing } from './tokens'

const EXAMPLES = [
  'A relaxed 5-day trip to Lisbon next month, mostly food and old town wandering',
  '10 days in Japan in spring -- Tokyo and Kyoto, a mix of sights and local food',
  'Long weekend road trip somewhere warm, nothing too packed',
]

/**
 * The floating AI entry point on the trips list -- unlike Ask Wayfare
 * (design/ask-wayfare.tsx), this one has nowhere to navigate to until the
 * trip actually exists, so the sheet stays open and shows its own loading
 * state through generateTrip() + materializeGeneratedTrip() rather than
 * closing immediately on submit. Always visible, even with no AI provider
 * connected -- see AiConnectPrompt.
 */
export function GenerateTripButton() {
  const { colors } = useAppTheme()
  const { provider } = useAiProvider()
  const { session } = useAuth()
  const ownerId = session?.user?.id ?? null
  const ready = provider.available && provider.supports('generateTrip')

  const [visible, setVisible] = useState(false)
  const [connectVisible, setConnectVisible] = useState(false)
  const [description, setDescription] = useState('')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<ElementRef<typeof TextInput>>(null)

  // Only a genuinely signed-out state (not just "no provider yet") hides the
  // button outright -- there's no owner to create the trip under at all.
  if (!ownerId) return null

  function close() {
    if (creating) return
    setVisible(false)
    setDescription('')
    setError(null)
  }

  async function submit() {
    const trimmed = description.trim()
    if (!trimmed || !ownerId) return
    setError(null)
    setCreating(true)
    try {
      const data = await provider.generateTrip({ description: trimmed })
      const tripId = await materializeGeneratedTrip(ownerId, data)
      setVisible(false)
      setDescription('')
      router.push({ pathname: '/trip/[id]', params: { id: tripId } })
    } catch (e) {
      setError(e instanceof CapabilityError ? e.message : 'Could not create that trip. Try again in a moment.')
    } finally {
      setCreating(false)
    }
  }

  return (
    <>
      <Pressable
        accessibilityRole='button'
        accessibilityLabel='Create a trip with AI'
        onPress={() => (ready ? setVisible(true) : setConnectVisible(true))}
        style={[styles.button, { backgroundColor: colors.red }]}
      >
        <Ionicons name='sparkles' size={16} color='#fff' />
        <Text variant='bodySemibold' color='#fff' size='small'>
          Create with AI
        </Text>
      </Pressable>

      <AiConnectPrompt visible={connectVisible} onClose={() => setConnectVisible(false)} feature='Create with AI' />

      <Modal
        visible={visible}
        transparent
        animationType='slide'
        onRequestClose={close}
        // Focusing only once the sheet has finished its slide-in, rather
        // than via autoFocus on mount, avoids the keyboard's own
        // presentation animation fighting the modal's -- together they
        // produced a visibly glitchy half-rendered keyboard toolbar on iOS.
        onShow={() => inputRef.current?.focus()}
      >
        <KeyboardAvoidingView style={styles.modalRoot} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <Pressable style={styles.backdrop} accessibilityLabel='Close' onPress={close} />
          <View style={[styles.sheet, { backgroundColor: colors.bg }]}>
            <ScrollView keyboardShouldPersistTaps='handled' contentContainerStyle={styles.sheetContent}>
              <View style={styles.sheetHeader}>
                <Text variant='display' size='h3'>
                  Create a trip with AI
                </Text>
                <Pressable accessibilityRole='button' accessibilityLabel='Close' onPress={close} hitSlop={8}>
                  <Ionicons name='close' size={22} color={colors.soft} />
                </Pressable>
              </View>
              <Text size='small' color={colors.soft} style={{ marginTop: spacing.xs }}>
                Describe the trip you want in your own words. We&apos;ll build out the destinations, places, and days
                for you -- you can edit anything afterward.
              </Text>

              <Text variant='bodyMedium' size='label' style={{ marginTop: spacing.lg, marginBottom: spacing.xs }}>
                What trip do you want?
              </Text>
              <TextInput
                ref={inputRef}
                value={description}
                onChangeText={setDescription}
                placeholder='e.g. A relaxed 5-day trip to Lisbon next month, mostly food and old town wandering'
                placeholderTextColor={colors.soft}
                multiline
                editable={!creating}
                style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
              />

              <View style={styles.suggestions}>
                {EXAMPLES.map((example) => (
                  <Pressable
                    key={example}
                    accessibilityRole='button'
                    disabled={creating}
                    onPress={() => setDescription(example)}
                    style={[styles.suggestionChip, { borderColor: colors.line }]}
                  >
                    <Text size='small'>{example}</Text>
                  </Pressable>
                ))}
              </View>

              {error ? (
                <Text color={colors.blocker} size='small' style={{ marginTop: spacing.md }}>
                  {error}
                </Text>
              ) : null}

              <View style={styles.footer}>
                <Button
                  title='Create'
                  onPress={submit}
                  loading={creating}
                  disabled={!description.trim()}
                  style={{ flex: 1 }}
                />
                <Button title='Cancel' variant='ghost' onPress={close} disabled={creating} style={{ flex: 1 }} />
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  )
}

const styles = StyleSheet.create({
  button: {
    position: 'absolute',
    right: spacing.lg,
    bottom: spacing.lg,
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
    minHeight: 90,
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
