import { useCallback, useRef, useState } from 'react'
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'

import { applyDaySync, type DaySyncPlan, hasDayContent, planDaySync, updateDayDestination } from '@/db/mutations/days'
import { createDestination } from '@/db/mutations/destinations'
import { InvalidDateRangeError, updateTripDates } from '@/db/mutations/trips'
import { getDays, type LocalDayRow } from '@/db/queries/days'
import { getDestinations, type LocalDestinationRow } from '@/db/queries/destinations'
import { getTrip, type LocalTripRow } from '@/db/queries/trips'
import { Button } from '@/design/button'
import { DateField } from '@/design/date-field'
import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { minTouchTarget, radius, spacing } from '@/design/tokens'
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
  const [days, setDays] = useState<LocalDayRow[]>([])

  const [datesError, setDatesError] = useState<string | null>(null)
  const [pendingDateChange, setPendingDateChange] = useState<{
    startDate: string
    endDate: string
    plan: DaySyncPlan
  } | null>(null)

  const [destinationName, setDestinationName] = useState('')
  const [addingDestination, setAddingDestination] = useState(false)
  const [destinationError, setDestinationError] = useState<string | null>(null)

  // load() isn't safe to run twice at once -- it can itself write (the day
  // auto-sync below), and two overlapping copies both reading the same
  // "before" state would both decide to add the same missing dates, racing
  // each other into DuplicateDayError. React's Strict Mode double-invoking
  // the focus effect on mount is enough to trigger that on its own, with no
  // version bump involved. This guard collapses any overlap into "run once
  // more after the current pass finishes" instead of two passes at once.
  const loadingRef = useRef(false)
  const reloadPendingRef = useRef(false)

  const load = useCallback(async () => {
    if (!id) return
    if (loadingRef.current) {
      reloadPendingRef.current = true
      return
    }
    loadingRef.current = true
    try {
      do {
        reloadPendingRef.current = false
        const fetchedTrip = await getTrip(id)
        setTrip(fetchedTrip)
        setDestinations(await getDestinations(id))

        let fetchedDays = await getDays(id)
        // Keeps the day list in sync with the trip's own date range on
        // every load, not just right after a date change -- covers a trip
        // that just got created (whatever default range it started with)
        // and anything else that could leave it out of sync. Additions
        // only, and silent: never destructive, so there's nothing here to
        // confirm. Shrinking the range only ever happens through
        // changeStartDate/changeEndDate below, which do ask first when it
        // would drop something.
        if (fetchedTrip && session?.user) {
          const plan = planDaySync(fetchedDays, fetchedTrip.start_date, fetchedTrip.end_date)
          if (plan.datesToAdd.length > 0) {
            await applyDaySync(id, session.user.id, { datesToAdd: plan.datesToAdd, daysToRemove: [] })
            fetchedDays = await getDays(id)
          }
        }
        setDays(fetchedDays)
      } while (reloadPendingRef.current)
    } finally {
      loadingRef.current = false
    }
  }, [id, session?.user])

  useFocusEffect(
    useCallback(() => {
      load()
      // eslint-disable-next-line react-hooks/exhaustive-deps -- version is a deliberate extra trigger, not a missing read
    }, [load, version])
  )

  function destinationFor(destinationId: string | null) {
    return destinations.find((d) => d.id === destinationId) ?? null
  }

  async function changeStartDate(startDate: string) {
    if (!trip) return
    await requestDateChange(startDate, trip.end_date)
  }

  async function changeEndDate(endDate: string) {
    if (!trip) return
    await requestDateChange(trip.start_date, endDate)
  }

  // Figures out what the day list would need to become for a candidate new
  // range *before* writing anything -- that way a cancelled confirmation
  // leaves both the dates and the days exactly as they were, instead of the
  // dates having already changed underneath an undecided day list.
  async function requestDateChange(startDate: string, endDate: string) {
    if (!trip) return
    setDatesError(null)
    if (endDate < startDate) {
      setDatesError(new InvalidDateRangeError().message)
      return
    }

    const plan = planDaySync(days, startDate, endDate)
    if (plan.daysToRemove.some(hasDayContent)) {
      setPendingDateChange({ startDate, endDate, plan })
      return
    }
    await commitDateChange(startDate, endDate, plan)
  }

  // Only ever applies plan.daysToRemove here, never plan.datesToAdd -- the
  // load() call right below already re-adds anything the new range needs
  // (see its own comment), and updateTripDates' own notifyLocalChange can
  // trigger that same load() from the version bump before this function's
  // next line even runs. Two call sites both racing to insert the same new
  // dates was the exact shape of the bug the reentrancy guard on load()
  // doesn't cover, since applyDaySync here never went through load() at
  // all. Removal has no such double: load() never removes anything on its
  // own, so this is the only place it happens.
  async function commitDateChange(startDate: string, endDate: string, plan: DaySyncPlan) {
    if (!trip || !session?.user) return
    setDatesError(null)
    try {
      await updateTripDates({ tripId: trip.id, startDate, endDate })
      await applyDaySync(trip.id, session.user.id, { datesToAdd: [], daysToRemove: plan.daysToRemove })
      setPendingDateChange(null)
      await load()
    } catch (e) {
      setDatesError(e instanceof InvalidDateRangeError ? e.message : String(e))
    }
  }

  function cancelDateChange() {
    setPendingDateChange(null)
  }

  async function addDestination() {
    const trimmed = destinationName.trim()
    if (!trimmed || !session?.user || !id) return
    setDestinationError(null)
    setAddingDestination(true)
    try {
      await createDestination({ tripId: id, name: trimmed, createdBy: session.user.id })
      setDestinationName('')
      await load()
    } catch (e) {
      setDestinationError(String(e))
    } finally {
      setAddingDestination(false)
    }
  }

  async function setDayDestination(dayId: string, destinationId: string | null) {
    await updateDayDestination(dayId, destinationId)
    await load()
  }

  // Only the days that actually have something on them are worth calling
  // out in the confirmation panel -- an empty day being dropped from a
  // shrinking range is the expected, silent case, and listing it alongside
  // the ones with real content would overstate what's actually at risk.
  const riskyDays = pendingDateChange?.plan.daysToRemove.filter(hasDayContent) ?? []
  const emptyDroppedCount = (pendingDateChange?.plan.daysToRemove.length ?? 0) - riskyDays.length

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
      <FlatList
        data={days}
        keyExtractor={(d) => d.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <>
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
            </View>

            {trip ? (
              <View style={[styles.panel, { borderColor: colors.line }]}>
                <Text variant='bodyMedium' size='label' style={{ marginBottom: spacing.sm }}>
                  Trip dates
                </Text>
                <View style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <DateField label='Start' value={trip.start_date} onChange={changeStartDate} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <DateField
                      label='End'
                      value={trip.end_date}
                      onChange={changeEndDate}
                      minimumDate={trip.start_date}
                    />
                  </View>
                </View>
                {datesError ? (
                  <Text color={colors.blocker} size='small' style={{ marginTop: spacing.sm }}>
                    {datesError}
                  </Text>
                ) : null}

                {pendingDateChange ? (
                  <View style={[styles.confirm, { borderColor: colors.blocker }]}>
                    <Text size='small'>
                      {riskyDays.length === 1
                        ? 'This range drops a day that already has something on it:'
                        : `This range drops ${riskyDays.length} days that already have something on them:`}
                    </Text>
                    <Text size='small' color={colors.soft}>
                      {riskyDays.map((d) => d.date).join(', ')}
                    </Text>
                    {emptyDroppedCount > 0 ? (
                      <Text size='small' color={colors.soft}>
                        Plus {emptyDroppedCount} empty day{emptyDroppedCount === 1 ? '' : 's'} with nothing on{' '}
                        {emptyDroppedCount === 1 ? 'it' : 'them'}.
                      </Text>
                    ) : null}
                    <View style={[styles.row, { marginTop: spacing.sm }]}>
                      <Button
                        title='Drop them'
                        onPress={() =>
                          commitDateChange(
                            pendingDateChange.startDate,
                            pendingDateChange.endDate,
                            pendingDateChange.plan
                          )
                        }
                      />
                      <Button title='Cancel' variant='ghost' onPress={cancelDateChange} />
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}

            <View style={[styles.panel, { borderColor: colors.line }]}>
              <Text variant='bodyMedium' size='label' style={{ marginBottom: spacing.sm }}>
                Add a destination
              </Text>
              <View style={styles.row}>
                <TextInput
                  value={destinationName}
                  onChangeText={setDestinationName}
                  placeholder='City or region'
                  placeholderTextColor={colors.soft}
                  style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
                />
                <Button
                  title='Add'
                  onPress={addDestination}
                  loading={addingDestination}
                  disabled={!destinationName.trim()}
                />
              </View>
              {destinationError ? (
                <Text color={colors.blocker} size='small' style={{ marginTop: spacing.sm }}>
                  {destinationError}
                </Text>
              ) : null}

              {destinations.length > 0 ? (
                <View style={[styles.chipRow, { marginTop: spacing.sm }]}>
                  {destinations.map((d) => (
                    <View key={d.id} style={[styles.chip, { borderColor: d.accent }]}>
                      <View style={[styles.chipDot, { backgroundColor: d.accent }]} />
                      <Text size='small'>{d.name}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          </>
        }
        ListEmptyComponent={
          <Text color={colors.soft} style={{ padding: spacing.lg, textAlign: 'center' }}>
            Set trip dates above to get a day for each date.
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
                accessibilityLabel={`Open ${item.date}`}
                onPress={() => router.push(`/trip/${id}/day/${item.id}`)}
                style={[styles.dayRowHeader, { minHeight: minTouchTarget }]}
              >
                <Text variant='bodySemibold' size='body'>
                  {item.date}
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
  header: { paddingHorizontal: spacing.md, paddingTop: spacing.lg },
  titleBlock: { paddingHorizontal: spacing.lg, gap: 2 },
  panel: { margin: spacing.lg, marginTop: 0, padding: spacing.md, borderWidth: 1, borderRadius: radius.panel },
  row: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  input: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
    fontSize: 16,
  },
  confirm: {
    marginTop: spacing.sm,
    padding: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.card,
    gap: spacing.xs,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.chip,
    minHeight: minTouchTarget,
  },
  chipDot: { width: 8, height: 8, borderRadius: 4 },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.sm },
  dayRow: {
    padding: spacing.md,
    borderWidth: 1,
    borderLeftWidth: 4,
    borderRadius: radius.card,
    gap: 2,
  },
  dayRowHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
})
