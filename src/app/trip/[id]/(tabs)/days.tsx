import { useCallback, useState } from 'react'
import { FlatList, Pressable, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useFocusEffect, useGlobalSearchParams } from 'expo-router'

import { updateDayDestination } from '@/db/mutations/days'
import { getDays, type LocalDayRow } from '@/db/queries/days'
import { getDestinations, type LocalDestinationRow } from '@/db/queries/destinations'
import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { minTouchTarget, radius, spacing } from '@/design/tokens'
import { formatDateLong } from '@/lib/dates'
import { useSync, useTripSync } from '@/lib/sync-context'

export default function Days() {
  // See places.tsx for why this is useGlobalSearchParams, not useLocalSearchParams.
  const { id } = useGlobalSearchParams<{ id: string }>()
  const { colors } = useAppTheme()
  const { version } = useSync()
  useTripSync(id)

  const [days, setDays] = useState<LocalDayRow[]>([])
  const [destinations, setDestinations] = useState<LocalDestinationRow[]>([])

  const load = useCallback(async () => {
    if (!id) return
    setDays(await getDays(id))
    setDestinations(await getDestinations(id))
  }, [id])

  useFocusEffect(
    useCallback(() => {
      load()
      // eslint-disable-next-line react-hooks/exhaustive-deps -- version is a deliberate extra trigger, not a missing read
    }, [load, version])
  )

  function destinationFor(destinationId: string | null) {
    return destinations.find((d) => d.id === destinationId) ?? null
  }

  async function setDayDestination(dayId: string, destinationId: string | null) {
    await updateDayDestination(dayId, destinationId)
    await load()
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
      <FlatList
        data={days}
        keyExtractor={(d) => d.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.titleBlock}>
            <Text variant='display' size='h2'>
              Days
            </Text>
          </View>
        }
        ListEmptyComponent={
          <Text color={colors.soft} style={{ padding: spacing.lg, textAlign: 'center' }}>
            No days yet -- set your trip&apos;s start and end date on the Overview tab.
          </Text>
        }
        renderItem={({ item }) => {
          const destination = destinationFor(item.destination_id)
          return (
            <View
              style={[styles.dayRow, { borderColor: colors.line, borderLeftColor: destination?.accent ?? colors.line }]}
            >
              {/* A button can't contain another button -- on web, accessibilityRole='button'
                  renders a real <button> tag, and the destination chips below are buttons
                  of their own, so the open-day tap target has to be a sibling of the chip
                  row rather than its ancestor. */}
              <Pressable
                accessibilityRole='button'
                accessibilityLabel={`Open ${formatDateLong(item.date)}`}
                onPress={() => router.push(`/trip/${id}/day/${item.id}`)}
                style={[styles.dayRowHeader, { minHeight: minTouchTarget }]}
              >
                <Text variant='bodySemibold' size='body'>
                  {formatDateLong(item.date)}
                </Text>
                <Text color={colors.soft}>›</Text>
              </Pressable>
              {destinations.length > 0 ? (
                <View style={[styles.chipRow, { marginTop: spacing.xs }]}>
                  {destinations.map((d) => {
                    const selected = item.destination_id === d.id
                    return (
                      <Pressable
                        key={d.id}
                        accessibilityRole='button'
                        accessibilityState={{ selected }}
                        onPress={() => setDayDestination(item.id, selected ? null : d.id)}
                        style={[
                          styles.chip,
                          { borderColor: d.accent, backgroundColor: selected ? d.accent : 'transparent' },
                        ]}
                      >
                        {selected ? null : <View style={[styles.chipDot, { backgroundColor: d.accent }]} />}
                        <Text size='small' color={selected ? '#fff' : colors.ink}>
                          {d.name}
                        </Text>
                      </Pressable>
                    )
                  })}
                </View>
              ) : null}
            </View>
          )
        }}
      />
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  titleBlock: { marginBottom: spacing.md },
  list: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xl, gap: spacing.sm },
  dayRow: {
    padding: spacing.md,
    borderWidth: 1,
    borderLeftWidth: 4,
    borderRadius: radius.card,
    gap: spacing.hairline,
  },
  dayRowHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.tight,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.chip,
    minHeight: minTouchTarget,
  },
  chipDot: { width: 8, height: 8, borderRadius: 4 },
})
