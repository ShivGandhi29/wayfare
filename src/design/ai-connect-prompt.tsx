import { Modal, Pressable, StyleSheet, View } from 'react-native'
import { router } from 'expo-router'

import { Button } from './button'
import { Text } from './text'
import { useAppTheme } from './theme'
import { radius, spacing } from './tokens'

type Props = {
  visible: boolean
  onClose: () => void
  /** Short, capitalized feature name used in the explainer sentence, e.g. "Ask Wayfare". */
  feature: string
}

/**
 * Shown instead of a capability's own compose sheet when no AI provider is
 * connected -- the floating AI buttons are always visible now (not hidden
 * when unconfigured), so tapping one needs to explain why nothing happens
 * yet and hand the user a direct path to fix it, rather than doing nothing
 * or erroring.
 */
export function AiConnectPrompt({ visible, onClose, feature }: Props) {
  const { colors } = useAppTheme()

  return (
    <Modal visible={visible} transparent animationType='fade' onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} accessibilityLabel='Close' onPress={onClose} />
        <View style={[styles.card, { backgroundColor: colors.bg }]}>
          <Text variant='display' size='h3'>
            Connect an AI provider
          </Text>
          <Text size='small' color={colors.soft} style={{ marginTop: spacing.sm }}>
            {feature} needs an AI provider connected first. Add a free API key from Claude, OpenAI, or Gemini in
            Settings -- it only takes a minute, and Gemini&apos;s free tier needs no card at all.
          </Text>
          <View style={styles.footer}>
            <Button
              title='Go to Settings'
              onPress={() => {
                onClose()
                router.push('/settings/provider')
              }}
              style={{ flex: 1 }}
            />
            <Button title='Not now' variant='ghost' onPress={onClose} style={{ flex: 1 }} />
          </View>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  card: { width: '100%', maxWidth: 420, borderRadius: radius.panel, padding: spacing.lg },
  footer: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
})
