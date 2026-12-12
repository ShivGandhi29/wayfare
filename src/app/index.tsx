import { useCallback, useState } from 'react'
import { FlatList, StyleSheet, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useFocusEffect } from 'expo-router'
import { v4 as uuid } from 'uuid'

import { Button } from '@/design/button'
import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { radius, spacing } from '@/design/tokens'
import { useAuth } from '@/lib/auth-context'
import { supabase } from '@/lib/supabase'
import { timeoutSignal } from '@/lib/timeout-signal'

const QUERY_TIMEOUT_MS = 10000

type TripRow = { id: string; title: string; start_date: string; end_date: string }

function toDateOnly(d: Date) {
  return d.toISOString().slice(0, 10)
}

export default function Trips() {
  const { colors } = useAppTheme()
  const { session } = useAuth()
  const [trips, setTrips] = useState<TripRow[]>([])
  const [loading, setLoading] = useState(true)
  const [title, setTitle] = useState('')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadTrips = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const { data, error: loadError } = await supabase
        .from('trips')
        .select('id, title, start_date, end_date')
        .order('start_date', { ascending: true })
        .abortSignal(timeoutSignal(QUERY_TIMEOUT_MS))
      if (loadError) {
        setError(loadError.message)
      } else {
        setTrips(data ?? [])
      }
    } catch (e) {
      setError(
        e instanceof Error && e.name === 'AbortError'
          ? 'Timed out reaching Supabase. Check your connection and pull to retry.'
          : String(e)
      )
    }
    setLoading(false)
  }, [])

  // Reload every time this screen gains focus, not just on first mount --
  // the most likely way data changes right now is this same screen's own
  // "create trip" form, but this also covers coming back from a future
  // trip-detail screen without needing a manual refresh affordance.
  useFocusEffect(
    useCallback(() => {
      loadTrips()
    }, [loadTrips])
  )

  async function createTrip() {
    const trimmed = title.trim()
    if (!trimmed || !session?.user) return
    setError(null)
    setCreating(true)
    const today = new Date()
    const end = new Date(today)
    end.setDate(end.getDate() + 6)

    try {
      const { error: insertError } = await supabase
        .from('trips')
        .insert({
          id: uuid(),
          owner_id: session.user.id,
          created_by: session.user.id,
          title: trimmed,
          start_date: toDateOnly(today),
          end_date: toDateOnly(end),
        })
        .abortSignal(timeoutSignal(QUERY_TIMEOUT_MS))
      if (insertError) {
        setError(insertError.message)
        return
      }
      setTitle('')
      loadTrips()
    } catch (e) {
      setError(e instanceof Error && e.name === 'AbortError' ? 'Timed out reaching Supabase. Try again.' : String(e))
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
        <Text
          variant='bodyMedium'
          size='label'
          color={colors.soft}
          onPress={() => supabase.auth.signOut()}
          style={{ padding: spacing.sm }}
        >
          Sign out
        </Text>
      </View>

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
        refreshing={loading}
        onRefresh={loadTrips}
        ListEmptyComponent={
          loading ? undefined : (
            <Text color={colors.soft} style={{ padding: spacing.lg, textAlign: 'center' }}>
              No trips yet. Create your first one above.
            </Text>
          )
        }
        renderItem={({ item }) => (
          <View style={[styles.tripRow, { borderColor: colors.line }]}>
            <Text variant='bodySemibold' size='body'>
              {item.title}
            </Text>
            <Text size='small' color={colors.soft}>
              {item.start_date} – {item.end_date}
            </Text>
          </View>
        )}
      />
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
  tripRow: { padding: spacing.md, borderWidth: 1, borderRadius: radius.card, gap: 2 },
})
