import { Tabs } from 'expo-router'

import { useAppTheme } from '@/design/theme'

// Text-only tabs, no icons -- the project has zero icon-library
// dependencies today (see Cost Policy in PLAN.md), same reasoning as the
// plain "›" chevron on day rows rather than pulling one in for two tabs.
export default function TripTabsLayout() {
  const { colors } = useAppTheme()

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.red,
        tabBarInactiveTintColor: colors.soft,
        tabBarStyle: { backgroundColor: colors.bg, borderTopColor: colors.line },
        // No icon library in the project (see Cost Policy) -- without this,
        // the web bottom-tabs renderer falls back to a generic triangle
        // glyph in place of an icon, which reads as a broken icon rather
        // than an intentional, icon-free tab.
        tabBarIcon: () => null,
      }}
    >
      <Tabs.Screen name='index' options={{ title: 'Overview' }} />
      <Tabs.Screen name='places' options={{ title: 'Places' }} />
      <Tabs.Screen name='map' options={{ title: 'Map' }} />
      <Tabs.Screen name='checklist' options={{ title: 'Checklist' }} />
      <Tabs.Screen name='bookings' options={{ title: 'Bookings' }} />
    </Tabs>
  )
}
