import { Ionicons } from '@expo/vector-icons'
import { Pressable, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useGlobalSearchParams } from 'expo-router'

import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { minTouchTarget, radius, spacing } from '@/design/tokens'

const ENTRIES = [
  { href: 'checklist', icon: 'checkbox-outline' as const, title: 'Checklist', subtitle: 'Things to do before you go' },
  { href: 'bookings', icon: 'ticket-outline' as const, title: 'Bookings', subtitle: 'Flights, hotels, and tickets' },
]

export default function More() {
  const { id } = useGlobalSearchParams<{ id: string }>()
  const { colors } = useAppTheme()

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
      <View style={styles.titleBlock}>
        <Text variant='display' size='h2'>
          More
        </Text>
      </View>

      <View style={styles.list}>
        {ENTRIES.map((entry) => (
          <Pressable
            key={entry.href}
            accessibilityRole='button'
            onPress={() => router.push(`/trip/${id}/${entry.href}`)}
            style={[styles.row, { borderColor: colors.line, minHeight: minTouchTarget }]}
          >
            <Ionicons name={entry.icon} size={22} color={colors.ink} />
            <View style={{ flex: 1 }}>
              <Text variant='bodyMedium' size='body'>
                {entry.title}
              </Text>
              <Text size='small' color={colors.soft}>
                {entry.subtitle}
              </Text>
            </View>
            <Ionicons name='chevron-forward' size={18} color={colors.soft} />
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  titleBlock: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, marginBottom: spacing.md },
  list: { paddingHorizontal: spacing.lg, gap: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: radius.card,
  },
})
