import { Stack } from 'expo-router'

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
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name='(tabs)' />
      <Stack.Screen name='day/[dayId]' />
      <Stack.Screen name='review' />
      <Stack.Screen name='ask' />
    </Stack>
  )
}
