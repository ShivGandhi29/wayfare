import { useCallback, useState } from 'react'
import { FlatList, StyleSheet, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'

import { createDestination } from '@/db/mutations/destinations'
import { getDestinations, type LocalDestinationRow } from '@/db/queries/destinations'
import { getTrip, type LocalTripRow } from '@/db/queries/trips'
import { Button } from '@/design/button'
import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { radius, spacing } from '@/design/tokens'
import { useAuth } from '@/lib/auth-context'
import { useSync, useTripSync } from '@/lib/sync-context'

export default function TripOverview() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { colors } = useAppTheme()
  const { session } = useAuth()
  const { version } = useSync()
  useTripSync(id)

  const [trip, setTrip] = useState<LocalTripRow | null>(null)
  const [destinations, setDestinations] = useState<LocalDestinationRow[]>([])
  const [name, setName] = useState('')
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!id) return
    try {
      setTrip(await getTrip(id))
      setDestinations(await getDestinations(id))
    } catch (e) {
      setError(String(e))
    }
  }, [id])

  useFocusEffect(
    useCallback(() => {
      load()
      // eslint-disable-next-line react-hooks/exhaustive-deps -- version is a deliberate extra trigger, not a missing read
    }, [load, version])
  )

  async function addDestination() {
    const trimmed = name.trim()
    if (!trimmed || !session?.user || !id) return
    setError(null)
    setAdding(true)
    try {
      await createDestination({ tripId: id, name: trimmed, createdBy: session.user.id })
      setName('')
      await load()
    } catch (e) {
      setError(String(e))
    } finally {
      setAdding(false)
    }
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
      <View style={styles.header}>
        <Text
          variant='bodyMedium'
          size='label'
          color={colors.soft}
          onPress={() => router.back()}
          style={{ padding: spacing.sm }}
        >
          ← Trips
        </Text>
      </View>

      <View style={styles.titleBlock}>
        <Text variant='display' size='h2'>
          {trip?.title ?? ' '}
        </Text>
        {trip ? (
          <Text size='small' color={colors.soft}>
            {trip.start_date} – {trip.end_date}
          </Text>
        ) : null}
      </View>

      <View style={[styles.newDestination, { borderColor: colors.line }]}>
        <Text variant='bodyMedium' size='label' style={{ marginBottom: spacing.sm }}>
          Add a destination
        </Text>
        <View style={styles.newDestinationRow}>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder='City or region'
            placeholderTextColor={colors.soft}
            style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
          />
          <Button title='Add' onPress={addDestination} loading={adding} disabled={!name.trim()} />
        </View>
        {error ? (
          <Text color={colors.blocker} size='small' style={{ marginTop: spacing.sm }}>
            {error}
          </Text>
        ) : null}
      </View>

      <FlatList
        data={destinations}
        keyExtractor={(d) => d.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <Text color={colors.soft} style={{ padding: spacing.lg, textAlign: 'center' }}>
            No destinations yet. Add the first one above.
          </Text>
        }
        renderItem={({ item }) => (
          <View style={[styles.destinationRow, { borderColor: colors.line, borderLeftColor: item.accent }]}>
            <Text variant='bodySemibold' size='body'>
              {item.name}
            </Text>
            {item.local_name ? (
              <Text size='small' color={colors.soft}>
                {item.local_name}
              </Text>
            ) : null}
          </View>
        )}
      />
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: spacing.md, paddingTop: spacing.lg },
  titleBlock: { paddingHorizontal: spacing.lg, gap: 2 },
  newDestination: { margin: spacing.lg, padding: spacing.md, borderWidth: 1, borderRadius: radius.panel },
  newDestinationRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  input: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
    fontSize: 16,
  },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.sm },
  destinationRow: {
    padding: spacing.md,
    borderWidth: 1,
    borderLeftWidth: 4,
    borderRadius: radius.card,
    gap: 2,
  },
})
