import { View } from 'react-native'

import { useSync } from '@/lib/sync-context'

import { Text } from './text'
import { useAppTheme } from './theme'
import { radius, spacing } from './tokens'

/**
 * Only renders when there's something to say. Calm by default -- nothing
 * shows while everything's synced, the same restraint the rest of the app
 * uses elsewhere (no row, no button, until there's a reason for one).
 *
 * "Pending" is expected, ordinary state here, not an error, so it reads as
 * "Syncing" rather than anything that sounds stuck or broken.
 */
export function SyncIndicator() {
  const { colors } = useAppTheme()
  const { status, pendingCount } = useSync()

  if (status === 'synced') return null

  const isOffline = status === 'offline'
  const dotColor = isOffline ? colors.info : colors.warn
  const bg = isOffline ? colors.infoBg : colors.warnBg
  const shortLabel = isOffline ? 'Offline' : `Syncing ${pendingCount}`
  const fullLabel = isOffline
    ? "Offline. Changes will sync once you're back online."
    : `${pendingCount} change${pendingCount === 1 ? '' : 's'} syncing`

  return (
    <View
      accessibilityRole='text'
      accessibilityLiveRegion='polite'
      accessibilityLabel={fullLabel}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs,
        borderRadius: radius.chip,
        backgroundColor: bg,
      }}
    >
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: dotColor }} />
      <Text size='label' color={dotColor}>
        {shortLabel}
      </Text>
    </View>
  )
}
