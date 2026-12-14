import { useCallback, useState } from 'react'
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useFocusEffect } from 'expo-router'

import { createTrip as createLocalTrip } from '@/db/mutations/trips'
import { getTrips, type LocalTripRow } from '@/db/queries/trips'
import { pullTrips } from '@/db/sync'
import { Button } from '@/design/button'
import { GenerateTripButton } from '@/design/generate-trip'
import { SyncIndicator } from '@/design/sync-indicator'
import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { radius, spacing } from '@/design/tokens'
import { useAuth } from '@/lib/auth-context'
import { formatDateLong, toDateOnly } from '@/lib/dates'
import { supabase } from '@/lib/supabase'
import { useSync } from '@/lib/sync-context'

export default function Trips() {
  const { colors } = useAppTheme()
  const { session, isPreview, exitPreviewMode } = useAuth()
  const { version } = useSync()
  const [trips, setTrips] = useState<LocalTripRow[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [title, setTitle] = useState('')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadTrips = useCallback(async () => {
    try {
      setTrips(await getTrips())
    } catch (e) {
      setError(String(e))
    }
    setLoading(false)
  }, [])

  // Reload every time this screen gains focus, not just on first mount --
  // the most likely way data changes right now is this same screen's own
  // "create trip" form, but this also covers coming back from a future
  // trip-detail screen without needing a manual refresh affordance.
  //
  // `version` is in the dep list purely to retrigger this while the screen
  // stays focused -- the local mirror can change for reasons this screen
  // didn't cause: a realtime event from another device, a queued mutation
  // finally flushing once back online.
  useFocusEffect(
    useCallback(() => {
      loadTrips()
      // eslint-disable-next-line react-hooks/exhaustive-deps -- version is a deliberate extra trigger, not a missing read
    }, [loadTrips, version])
  )

  async function handlePullToRefresh() {
    setRefreshing(true)
    await pullTrips()
    await loadTrips()
    setRefreshing(false)
  }

  async function createTrip() {
    const trimmed = title.trim()
    if (!trimmed || !session?.user) return
    setError(null)
    setCreating(true)
    const today = new Date()
    const end = new Date(today)
    end.setDate(end.getDate() + 6)

    try {
      const id = await createLocalTrip({
        title: trimmed,
        startDate: toDateOnly(today),
        endDate: toDateOnly(end),
        ownerId: session.user.id,
      })
      setTitle('')
      // Straight into the new trip -- that's where setting real dates and
      // adding a destination actually happens, not back on this list.
      router.push({ pathname: '/trip/[id]', params: { id } })
    } catch (e) {
      setError(String(e))
    } finally {
      setCreating(false)
    }
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
      <View style={styles.header}>
        <Text variant='display' size='h2'>
          Your trips
        </Text>
        <View style={styles.headerRight}>
          <SyncIndicator />
          <Text
            variant='bodyMedium'
            size='label'
            color={colors.soft}
            onPress={() => router.push('/settings')}
            style={{ padding: spacing.sm }}
          >
            Settings
          </Text>
          <Text
            variant='bodyMedium'
            size='label'
            color={colors.soft}
            onPress={() => (isPreview ? exitPreviewMode() : supabase.auth.signOut())}
            style={{ padding: spacing.sm }}
          >
            {isPreview ? 'Exit preview' : 'Sign out'}
          </Text>
        </View>
      </View>
      {isPreview ? (
        <Text size='small' color={colors.info} style={{ paddingHorizontal: spacing.lg, marginTop: -spacing.sm }}>
          Previewing — nothing here is saved to a server.
        </Text>
      ) : null}

      <View style={[styles.newTrip, { borderColor: colors.line }]}>
        <Text variant='bodyMedium' size='label' style={{ marginBottom: spacing.sm }}>
          New trip
        </Text>
        <View style={styles.newTripRow}>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder='Trip name'
            placeholderTextColor={colors.soft}
            style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
          />
          <Button title='Create' onPress={createTrip} loading={creating} disabled={!title.trim()} />
        </View>
        {error ? (
          <Text color={colors.blocker} size='small' style={{ marginTop: spacing.sm }}>
            {error}
          </Text>
        ) : null}
      </View>

      <FlatList
        data={trips}
        keyExtractor={(t) => t.id}
        contentContainerStyle={styles.list}
        refreshing={refreshing}
        onRefresh={handlePullToRefresh}
        ListEmptyComponent={
          loading ? undefined : (
            <Text color={colors.soft} style={{ padding: spacing.lg, textAlign: 'center' }}>
              No trips yet. Create your first one above.
            </Text>
          )
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole='button'
            onPress={() => router.push({ pathname: '/trip/[id]', params: { id: item.id } })}
            style={({ pressed }) => [styles.tripRow, { borderColor: colors.line, opacity: pressed ? 0.7 : 1 }]}
          >
            <Text variant='bodySemibold' size='body'>
              {item.title}
            </Text>
            <Text size='small' color={colors.soft}>
              {formatDateLong(item.start_date)} – {formatDateLong(item.end_date)}
            </Text>
          </Pressable>
        )}
      />

      <GenerateTripButton />
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  newTrip: { margin: spacing.lg, padding: spacing.md, borderWidth: 1, borderRadius: radius.panel },
  newTripRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  input: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
    fontSize: 16,
  },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.sm },
  tripRow: { padding: spacing.md, borderWidth: 1, borderRadius: radius.card, gap: spacing.hairline },
})
