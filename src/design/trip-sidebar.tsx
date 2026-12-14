import { Ionicons } from '@expo/vector-icons'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { router, usePathname } from 'expo-router'

import { Text } from './text'
import { useAppTheme } from './theme'
import { minTouchTarget, radius, spacing } from './tokens'

type IconName = keyof typeof Ionicons.glyphMap

// expo-router's typed routes only accept these as literal pathnames (checked
// against the generated route table), not an arbitrary string built from a
// data array -- so segment is both the match-by-prefix key and, through
// pathnameFor below, the literal expo-router expects.
type Segment = '' | 'days' | 'places' | 'map' | 'checklist' | 'bookings' | 'review'

type NavItem = {
  key: string
  segment: Segment
  label: string
  icon: IconName
  activeIcon: IconName
  badge?: number
}

function pathnameFor(segment: Segment) {
  switch (segment) {
    case '':
      return '/trip/[id]' as const
    case 'days':
      return '/trip/[id]/days' as const
    case 'places':
      return '/trip/[id]/places' as const
    case 'map':
      return '/trip/[id]/map' as const
    case 'checklist':
      return '/trip/[id]/checklist' as const
    case 'bookings':
      return '/trip/[id]/bookings' as const
    case 'review':
      return '/trip/[id]/review' as const
  }
}

type Props = {
  tripId: string
  reviewCount: number
  checklistCount: number
}

export const SIDEBAR_WIDTH = 240

/**
 * Replaces the bottom tab bar on wide screens (see tokens.breakpoints.sidebar) --
 * same destinations as (tabs)/_layout.tsx's <Tabs.Screen> list plus the two
 * routes normally tucked behind More, since a sidebar has room to show them
 * directly instead of behind a menu.
 */
export function TripSidebar({ tripId, reviewCount, checklistCount }: Props) {
  const { colors } = useAppTheme()
  const pathname = usePathname()

  const tripItems: NavItem[] = [
    { key: 'index', segment: '', label: 'Overview', icon: 'compass-outline', activeIcon: 'compass' },
    { key: 'days', segment: 'days', label: 'Days', icon: 'calendar-outline', activeIcon: 'calendar' },
    { key: 'places', segment: 'places', label: 'Places', icon: 'location-outline', activeIcon: 'location' },
    { key: 'map', segment: 'map', label: 'Map', icon: 'map-outline', activeIcon: 'map' },
  ]

  const planItems: NavItem[] = [
    {
      key: 'checklist',
      segment: 'checklist',
      label: 'Checklist',
      icon: 'checkbox-outline',
      activeIcon: 'checkbox',
      badge: checklistCount,
    },
    { key: 'bookings', segment: 'bookings', label: 'Bookings', icon: 'ticket-outline', activeIcon: 'ticket' },
    {
      key: 'review',
      segment: 'review',
      label: 'AI review',
      icon: 'sparkles-outline',
      activeIcon: 'sparkles',
      badge: reviewCount,
    },
  ]

  function isActive(item: NavItem) {
    const base = `/trip/${tripId}`
    return item.segment === '' ? pathname === base : pathname.startsWith(`${base}/${item.segment}`)
  }

  function renderItem(item: NavItem) {
    const active = isActive(item)
    return (
      <Pressable
        key={item.key}
        accessibilityRole='button'
        accessibilityLabel={item.label}
        onPress={() => router.push({ pathname: pathnameFor(item.segment), params: { id: tripId } })}
        style={[styles.row, active && { backgroundColor: colors.red }]}
      >
        <Ionicons name={active ? item.activeIcon : item.icon} size={18} color={active ? '#fff' : colors.ink} />
        <Text variant='bodyMedium' size='small' color={active ? '#fff' : colors.ink} style={{ flex: 1 }}>
          {item.label}
        </Text>
        {item.badge ? (
          <View style={[styles.badge, { backgroundColor: active ? '#fff' : colors.red }]}>
            <Text size='label' variant='bodySemibold' color={active ? colors.red : '#fff'}>
              {item.badge}
            </Text>
          </View>
        ) : null}
      </Pressable>
    )
  }

  return (
    <View style={[styles.sidebar, { backgroundColor: colors.panel, borderRightColor: colors.line }]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.brand}>
          <Ionicons name='airplane-outline' size={20} color={colors.red} />
          <Text variant='display' size='h3' color={colors.red}>
            Wayfare
          </Text>
        </View>

        <Pressable
          accessibilityRole='button'
          accessibilityLabel='All trips'
          onPress={() => router.push('/')}
          style={styles.allTrips}
        >
          <Ionicons name='chevron-back' size={16} color={colors.soft} />
          <Text size='small' color={colors.soft}>
            All trips
          </Text>
        </Pressable>

        <Text size='label' color={colors.soft} style={styles.sectionLabel}>
          This trip
        </Text>
        {tripItems.map(renderItem)}

        <Text size='label' color={colors.soft} style={[styles.sectionLabel, { marginTop: spacing.lg }]}>
          Plan
        </Text>
        {planItems.map(renderItem)}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  sidebar: { width: SIDEBAR_WIDTH, borderRightWidth: 1 },
  scrollContent: { padding: spacing.md },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.lg,
    paddingHorizontal: spacing.xs,
  },
  allTrips: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.lg,
    paddingHorizontal: spacing.xs,
    minHeight: minTouchTarget,
  },
  sectionLabel: { paddingHorizontal: spacing.xs, marginBottom: spacing.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    minHeight: minTouchTarget,
    borderRadius: radius.card,
    marginBottom: spacing.hairline,
  },
  badge: { minWidth: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
})
