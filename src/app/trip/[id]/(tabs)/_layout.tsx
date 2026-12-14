import { useCallback, useState } from 'react'
import { Ionicons } from '@expo/vector-icons'
import { Slot, Tabs, useFocusEffect, useGlobalSearchParams } from 'expo-router'
import { useWindowDimensions, View } from 'react-native'

import { getChecklistItems } from '@/db/queries/checklist'
import { getSuggestedDayItems } from '@/db/queries/day-items'
import { getOpenFlags } from '@/db/queries/flags'
import { breakpoints } from '@/design/tokens'
import { TripSidebar } from '@/design/trip-sidebar'
import { useAppTheme } from '@/design/theme'
import { useSync } from '@/lib/sync-context'

type IconName = keyof typeof Ionicons.glyphMap

function tabIcon(outline: IconName, filled: IconName) {
  function TabIcon({ focused, color, size }: { focused: boolean; color: unknown; size: number }) {
    return <Ionicons name={focused ? filled : outline} size={size} color={color as string} />
  }
  return TabIcon
}

export default function TripTabsLayout() {
  const { colors } = useAppTheme()
  const { id } = useGlobalSearchParams<{ id: string }>()
  const { version } = useSync()
  const { width } = useWindowDimensions()
  const isSidebar = width >= breakpoints.sidebar

  // Checklist and Bookings live under More now that they're not top-level
  // tabs -- this badge is the only way an open checklist item stays visible
  // without opening that menu. Bookings have no open/closed concept to
  // count the same way, so the badge is checklist-only. The sidebar shows
  // both directly (room for a full list, not a squeezed-in menu), plus an
  // AI review badge the bottom tab bar has never needed.
  const [openChecklistCount, setOpenChecklistCount] = useState(0)
  const [reviewCount, setReviewCount] = useState(0)

  useFocusEffect(
    useCallback(() => {
      if (!id) return
      getChecklistItems(id).then((items) => setOpenChecklistCount(items.filter((i) => !i.done_at).length))
      if (isSidebar) {
        Promise.all([getOpenFlags(id), getSuggestedDayItems(id)]).then(([flags, suggested]) =>
          setReviewCount(flags.length + suggested.length)
        )
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps -- version is a deliberate extra trigger, not a missing read
    }, [id, version, isSidebar])
  )

  if (isSidebar && id) {
    return (
      <View style={{ flex: 1, flexDirection: 'row' }}>
        <TripSidebar tripId={id} reviewCount={reviewCount} checklistCount={openChecklistCount} />
        <View style={{ flex: 1 }}>
          <Slot />
        </View>
      </View>
    )
  }

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.red,
        tabBarInactiveTintColor: colors.soft,
        tabBarStyle: { backgroundColor: colors.bg, borderTopColor: colors.line },
      }}
    >
      <Tabs.Screen name='index' options={{ title: 'Overview', tabBarIcon: tabIcon('compass-outline', 'compass') }} />
      <Tabs.Screen name='days' options={{ title: 'Days', tabBarIcon: tabIcon('calendar-outline', 'calendar') }} />
      <Tabs.Screen name='places' options={{ title: 'Places', tabBarIcon: tabIcon('location-outline', 'location') }} />
      <Tabs.Screen name='map' options={{ title: 'Map', tabBarIcon: tabIcon('map-outline', 'map') }} />
      <Tabs.Screen
        name='more'
        options={{
          title: 'More',
          tabBarIcon: tabIcon('ellipsis-horizontal-circle-outline', 'ellipsis-horizontal-circle'),
          tabBarBadge: openChecklistCount > 0 ? openChecklistCount : undefined,
        }}
      />
      {/* Kept as routable screens (/trip/[id]/checklist, /trip/[id]/bookings) but
          hidden from the tab bar -- reached from the More menu instead. */}
      <Tabs.Screen name='checklist' options={{ href: null }} />
      <Tabs.Screen name='bookings' options={{ href: null }} />
    </Tabs>
  )
}
