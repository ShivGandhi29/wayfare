import 'react-native-get-random-values'

import { BarlowCondensed_600SemiBold, BarlowCondensed_700Bold } from '@expo-google-fonts/barlow-condensed'
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter'
import { NotoSansSC_500Medium } from '@expo-google-fonts/noto-sans-sc'
import { useFonts } from 'expo-font'
import { Stack } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { useEffect } from 'react'
import { GestureHandlerRootView } from 'react-native-gesture-handler'

import { AuthProvider, useAuth } from '@/lib/auth-context'
import { SyncProvider } from '@/lib/sync-context'
import { ThemeProvider } from '@/design/theme'

SplashScreen.preventAutoHideAsync()

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    BarlowCondensed_600SemiBold,
    BarlowCondensed_700Bold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    NotoSansSC_500Medium,
  })

  if (!fontsLoaded) {
    return null
  }

  return (
    // react-native-gesture-handler requires the app root inside this view --
    // needed for the Map tab's pan/pinch gestures (see trip/[id]/(tabs)/map.tsx).
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <AuthProvider>
          <SyncProvider>
            <RootNavigator />
          </SyncProvider>
        </AuthProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  )
}

function RootNavigator() {
  const { session, isLoading } = useAuth()

  useEffect(() => {
    if (!isLoading) {
      SplashScreen.hideAsync()
    }
  }, [isLoading])

  if (isLoading) {
    return null
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!!session}>
        <Stack.Screen name='index' />
        <Stack.Screen name='trip/[id]' />
        <Stack.Screen name='settings/index' />
        <Stack.Screen name='settings/provider' />
        <Stack.Screen name='settings/usage' />
      </Stack.Protected>
      <Stack.Protected guard={!session}>
        <Stack.Screen name='(auth)/sign-in' />
      </Stack.Protected>
      {/* Design-system reference, reachable either way -- no trip data on it. */}
      <Stack.Screen name='dev-tokens' />
    </Stack>
  )
}
