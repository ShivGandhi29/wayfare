import { useCallback, useState } from 'react'
import { Ionicons } from '@expo/vector-icons'
import { View } from 'react-native'
import { Tabs, useFocusEffect, useGlobalSearchParams } from 'expo-router'

import { useAiProvider } from '@/ai/registry'
import { getChecklistItems } from '@/db/queries/checklist'
import { AskWayfareButton } from '@/design/ask-wayfare'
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
  const { provider } = useAiProvider()

  // Checklist and Bookings live under More now that they're not top-level
  // tabs -- this badge is the only way an open checklist item stays visible
  // without opening that menu. Bookings have no open/closed concept to
  // count the same way, so the badge is checklist-only.
  const [openChecklistCount, setOpenChecklistCount] = useState(0)

  useFocusEffect(
    useCallback(() => {
      if (!id) return
      getChecklistItems(id).then((items) => setOpenChecklistCount(items.filter((i) => !i.done_at).length))
      // eslint-disable-next-line react-hooks/exhaustive-deps -- version is a deliberate extra trigger, not a missing read
    }, [id, version])
  )

  return (
    <View style={{ flex: 1 }}>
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

      {/* Rendered once here, not per-tab, so it stays pinned across Overview/Days/Places/Map. */}
      {id && provider.available && provider.supports('askTrip') ? <AskWayfareButton tripId={id} /> : null}
    </View>
  )
}
