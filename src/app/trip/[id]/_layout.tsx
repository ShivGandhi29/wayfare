import { View } from 'react-native'
import { Stack, usePathname, useGlobalSearchParams } from 'expo-router'

import { AskWayfareButton } from '@/design/ask-wayfare'

/**
 * One trip gets one Stack entry (pushed from the trips list), which owns
 * everything scoped to it: the tab bar for its top-level screens, and
 * anything pushed on top of that, like the day detail screen. Switching
 * tabs never pushes a new Stack entry -- router.back() on any tab still
 * pops straight out to the trips list, and pushing day/[dayId] from inside
 * a tab still goes through this same Stack, so its own "back" correctly
 * returns to whichever tab pushed it.
 */
export default function TripLayout() {
  const { id } = useGlobalSearchParams<{ id: string }>()
  const pathname = usePathname()
  // Rendered once here (not per-tab/per-screen) so it floats over every
  // screen scoped to this trip -- the tabs, day detail, and review -- except
  // the ask screen itself, which would otherwise show a button for the
  // screen it's already on.
  const showAskButton = id && !pathname.endsWith('/ask')

  return (
    <View style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name='(tabs)' />
        <Stack.Screen name='day/[dayId]' />
        <Stack.Screen name='review' />
        <Stack.Screen name='ask' />
      </Stack>
      {showAskButton ? <AskWayfareButton tripId={id} /> : null}
    </View>
  )
}
