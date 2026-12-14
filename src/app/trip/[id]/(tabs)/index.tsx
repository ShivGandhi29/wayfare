import { useCallback, useMemo, useRef, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { LinearGradient } from 'expo-linear-gradient'
import { router, useFocusEffect, useGlobalSearchParams } from 'expo-router'

import { CapabilityError } from '@/ai/capability-error'
import { useAiProvider } from '@/ai/registry'
import { applyDaySync, type DaySyncPlan, hasDayContent, planDaySync } from '@/db/mutations/days'
import { createDestination } from '@/db/mutations/destinations'
import { createFlag } from '@/db/mutations/flags'
import { createIdea, deleteIdea } from '@/db/mutations/ideas'
import { EmptyTripTitleError, InvalidDateRangeError, updateTripDates, updateTripSubtitle, updateTripTitle } from '@/db/mutations/trips'
import { getDays, type LocalDayRow } from '@/db/queries/days'
import { getDayItems, getSuggestedDayItems, type DaySlot, type LocalDayItemRow } from '@/db/queries/day-items'
import { getDestinations, type LocalDestinationRow } from '@/db/queries/destinations'
import { getOpenFlags, type LocalFlagRow } from '@/db/queries/flags'
import { getIdeas, type LocalIdeaRow } from '@/db/queries/ideas'
import { getPlaces, type LocalPlaceRow } from '@/db/queries/places'
import { getTrip, type LocalTripRow } from '@/db/queries/trips'
import { Button } from '@/design/button'
import { heroColorsFor } from '@/design/country-colors'
import { DateField } from '@/design/date-field'
import { DayStrip, DayStripLegend } from '@/design/day-strip'
import { DestinationSearchField, type DestinationSelection } from '@/design/destination-search'
import { SEVERITY_LABELS, severityColors } from '@/design/severity'
import { SyncIndicator } from '@/design/sync-indicator'
import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { fonts, minTouchTarget, radius, spacing, type } from '@/design/tokens'
import { useAuth } from '@/lib/auth-context'
import { daysUntil, formatDateLong } from '@/lib/dates'
import { useSync, useTripSync } from '@/lib/sync-context'

// Same fixed order as the day detail screen and src/ai/context.ts -- not the
// DB's own sort column, which doesn't exist on day_items across slots.
const SLOT_ORDER: DaySlot[] = ['morning', 'afternoon', 'evening', 'transport', 'food']

/** The hero's big number: days until the trip starts, days left once it has, or null once it's over. */
function tripCountdown(trip: LocalTripRow): { count: number; label: string } | null {
  const toStart = daysUntil(trip.start_date)
  if (toStart > 0) return { count: toStart, label: toStart === 1 ? 'day to go' : 'days to go' }
  const toEnd = daysUntil(trip.end_date)
  if (toEnd >= 0) return { count: toEnd, label: toEnd === 1 ? 'day left' : toEnd === 0 ? 'last day' : 'days left' }
  return null
}

type UpNext = { day: LocalDayRow; item: LocalDayItemRow }

/** The first plan item (slot order, not sort order) on the first day from today onward -- null once the trip has nothing left ahead of it. */
async function findUpNext(days: LocalDayRow[]): Promise<UpNext | null> {
  const fromToday = days.filter((d) => daysUntil(d.date) >= 0)
  for (const day of fromToday) {
    const items = (await getDayItems(day.id)).filter((i) => i.kind === 'plan')
    for (const slot of SLOT_ORDER) {
      const found = items.find((i) => i.slot === slot)
      if (found) return { day, item: found }
    }
  }
  return null
}

export default function TripOverview() {
  // See places.tsx for why this is useGlobalSearchParams, not
  // useLocalSearchParams, now that both screens are Tabs leaves.
  const { id } = useGlobalSearchParams<{ id: string }>()
  const { colors } = useAppTheme()
  const { session } = useAuth()
  const { version } = useSync()
  const { provider } = useAiProvider()
  useTripSync(id)

  const [trip, setTrip] = useState<LocalTripRow | null>(null)
  const [destinations, setDestinations] = useState<LocalDestinationRow[]>([])
  const [days, setDays] = useState<LocalDayRow[]>([])
  const [ideas, setIdeas] = useState<LocalIdeaRow[]>([])
  const [places, setPlaces] = useState<LocalPlaceRow[]>([])
  const [flags, setFlags] = useState<LocalFlagRow[]>([])
  const [upNext, setUpNext] = useState<UpNext | null>(null)
  const [reviewCount, setReviewCount] = useState(0)

  const [auditing, setAuditing] = useState(false)
  const [auditError, setAuditError] = useState<string | null>(null)

  const [titleDraft, setTitleDraft] = useState<string | null>(null)
  const [titleError, setTitleError] = useState<string | null>(null)

  const [subtitleDraft, setSubtitleDraft] = useState<string | null>(null)
  const [subtitleError, setSubtitleError] = useState<string | null>(null)

  const [datesError, setDatesError] = useState<string | null>(null)
  const [pendingDateChange, setPendingDateChange] = useState<{
    startDate: string
    endDate: string
    plan: DaySyncPlan
  } | null>(null)

  const [addingDestination, setAddingDestination] = useState(false)
  const [destinationError, setDestinationError] = useState<string | null>(null)
  const [highlightedDestinationId, setHighlightedDestinationId] = useState<string | null>(null)
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [ideaTitle, setIdeaTitle] = useState('')
  const [ideaNote, setIdeaNote] = useState('')
  const [ideaPlaceId, setIdeaPlaceId] = useState<string | null>(null)
  const [addingIdea, setAddingIdea] = useState(false)
  const [ideaError, setIdeaError] = useState<string | null>(null)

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
        setIdeas(await getIdeas(id))
        setPlaces(await getPlaces(id))
        const [openFlags, suggestedItems] = await Promise.all([getOpenFlags(id), getSuggestedDayItems(id)])
        setFlags(openFlags)
        setReviewCount(openFlags.length + suggestedItems.length)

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
        setUpNext(await findUpNext(fetchedDays))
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

  const placesById = useMemo(() => new Map(places.map((p) => [p.id, p])), [places])
  const destinationsById = useMemo(() => new Map(destinations.map((d) => [d.id, d])), [destinations])
  // Country rows (parent_id null) with their nested city rows, for the "Add
  // a destination" panel's grouped display -- the same country-stays/
  // city-nests shape the trip-creation flow uses. Every other reader of
  // `destinations` in this file (hero gradient, day strip, chips) still
  // treats the list as flat, by design (see Request J's scope decision).
  const destinationGroups = useMemo(() => {
    const topLevel = destinations.filter((d) => !d.parent_id)
    return topLevel.map((country) => ({
      country,
      cities: destinations.filter((d) => d.parent_id === country.id),
    }))
  }, [destinations])
  const countdown = trip ? tripCountdown(trip) : null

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

  async function saveTitle(value: string) {
    if (!id) return
    const trimmed = value.trim()
    if (trimmed === (trip?.title ?? '')) {
      setTitleDraft(null)
      return
    }
    setTitleError(null)
    try {
      await updateTripTitle({ tripId: id, title: trimmed })
      setTitleDraft(null)
      await load()
    } catch (e) {
      setTitleError(e instanceof EmptyTripTitleError ? e.message : String(e))
    }
  }

  async function saveSubtitle(value: string) {
    if (!id) return
    const trimmed = value.trim()
    if (trimmed === (trip?.subtitle ?? '')) {
      setSubtitleDraft(null)
      return
    }
    setSubtitleError(null)
    try {
      await updateTripSubtitle({ tripId: id, subtitle: trimmed })
      setSubtitleDraft(null)
      await load()
    } catch (e) {
      setSubtitleError(String(e))
    }
  }

  function flashHighlightDestination(destinationId: string) {
    setHighlightedDestinationId(destinationId)
    if (highlightTimer.current) clearTimeout(highlightTimer.current)
    highlightTimer.current = setTimeout(
      () => setHighlightedDestinationId((current) => (current === destinationId ? null : current)),
      900
    )
  }

  /**
   * Same country-stays/city-nests model as the trip-creation flow
   * (src/app/index.tsx): a bare country reuses its existing top-level row
   * instead of duplicating it, and a city nests under its country's row,
   * creating that row first if this trip doesn't have it yet.
   */
  async function addDestination(selection: DestinationSelection) {
    // Guards the two-write "create country, then create city under it" path
    // below from a second tap landing before `destinations` has reloaded --
    // without it, two rapid picks in the same new country could each decide
    // no country row exists yet and create two.
    if (!session?.user || !id || addingDestination) return
    setDestinationError(null)

    const countryRow = destinations.find((d) => !d.parent_id && d.country_code === selection.countryCode)

    if (selection.level === 'country') {
      if (countryRow) {
        flashHighlightDestination(countryRow.id)
        return
      }
      setAddingDestination(true)
      try {
        await createDestination({
          tripId: id,
          name: selection.countryName,
          countryCode: selection.countryCode,
          createdBy: session.user.id,
        })
        await load()
      } catch (e) {
        setDestinationError(String(e))
      } finally {
        setAddingDestination(false)
      }
      return
    }

    if (countryRow) {
      const duplicate = destinations.find(
        (d) => d.parent_id === countryRow.id && d.name.toLowerCase() === selection.name.toLowerCase()
      )
      if (duplicate) {
        flashHighlightDestination(duplicate.id)
        return
      }
    }

    setAddingDestination(true)
    try {
      const parentId = countryRow
        ? countryRow.id
        : await createDestination({
            tripId: id,
            name: selection.countryName,
            countryCode: selection.countryCode,
            createdBy: session.user.id,
          })
      await createDestination({
        tripId: id,
        name: selection.name,
        countryCode: selection.countryCode,
        parentId,
        createdBy: session.user.id,
      })
      await load()
    } catch (e) {
      setDestinationError(String(e))
    } finally {
      setAddingDestination(false)
    }
  }

  async function addIdea() {
    const trimmed = ideaTitle.trim()
    if (!trimmed || !session?.user || !id) return
    setIdeaError(null)
    setAddingIdea(true)
    try {
      await createIdea({
        tripId: id,
        title: trimmed,
        note: ideaNote.trim(),
        placeId: ideaPlaceId,
        createdBy: session.user.id,
      })
      setIdeaTitle('')
      setIdeaNote('')
      setIdeaPlaceId(null)
      await load()
    } catch (e) {
      setIdeaError(String(e))
    } finally {
      setAddingIdea(false)
    }
  }

  async function removeIdea(ideaId: string) {
    setIdeaError(null)
    try {
      await deleteIdea(ideaId)
      await load()
    } catch (e) {
      setIdeaError(String(e))
    }
  }

  /** Runs Phase 6's first real capability -- see docs/ai-layer.md's "nothing writes directly" rule: this only ever inserts into flags, never edits the trip itself. */
  async function checkTrip() {
    if (!id) return
    setAuditError(null)
    setAuditing(true)
    try {
      const newFlags = await provider.auditTrip({ tripId: id })
      for (const flag of newFlags) {
        await createFlag(id, flag)
      }
      await load()
    } catch (e) {
      if (e instanceof CapabilityError) {
        setAuditError(e.message)
      } else {
        setAuditError('Could not check this trip. Try again in a moment.')
      }
    } finally {
      setAuditing(false)
    }
  }

  // Only the days that actually have something on them are worth calling
  // out in the confirmation panel -- an empty day being dropped from a
  // shrinking range is the expected, silent case, and listing it alongside
  // the ones with real content would overstate what's actually at risk.
  const riskyDays = pendingDateChange?.plan.daysToRemove.filter(hasDayContent) ?? []
  const emptyDroppedCount = (pendingDateChange?.plan.daysToRemove.length ?? 0) - riskyDays.length

  const avatarInitial = session?.user?.email?.trim().charAt(0).toUpperCase() || null
  const upNextPlace = upNext?.item.place_id ? placesById.get(upNext.item.place_id) : null
  const upNextDestination = upNext ? destinationsById.get(upNext.day.destination_id ?? '') ?? null : null
  const visibleFlags = flags.slice(0, 3)
  // The trip's first destination (by sort order, same ordering the chips and
  // day strip already use) decides the hero's colour -- a trip spanning
  // several countries still gets one consistent header rather than one that
  // shifts as destinations are added.
  const heroColors = heroColorsFor(destinations[0]?.country_code, colors.hero)

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
      <ScrollView contentContainerStyle={styles.list}>
        <LinearGradient colors={heroColors} style={styles.hero}>
          <View style={styles.heroHeader}>
            <Text
              variant='bodyMedium'
              size='label'
              color='rgba(255,255,255,0.85)'
              onPress={() => router.back()}
              style={{ padding: spacing.sm }}
            >
              ← Trips
            </Text>
            <View style={styles.heroHeaderRight}>
              <SyncIndicator />
              {avatarInitial ? (
                <View style={styles.avatar}>
                  <Text size='label' color='#fff'>
                    {avatarInitial}
                  </Text>
                </View>
              ) : null}
              {reviewCount > 0 ? (
                <Text
                  variant='bodyMedium'
                  size='label'
                  color={colors.booking}
                  accessibilityLabel={`Review, ${reviewCount} item${reviewCount === 1 ? '' : 's'} need attention`}
                  onPress={() => router.push({ pathname: '/trip/[id]/review', params: { id } })}
                  style={{ padding: spacing.sm }}
                >
                  Review · {reviewCount}
                </Text>
              ) : null}
            </View>
          </View>

          <View style={styles.heroTop}>
            <View style={{ flex: 1 }}>
              <TextInput
                value={titleDraft ?? trip?.title ?? ''}
                onChangeText={setTitleDraft}
                onBlur={() => saveTitle(titleDraft ?? trip?.title ?? '')}
                placeholder='Trip name'
                placeholderTextColor='rgba(255,255,255,0.55)'
                multiline
                style={styles.titleInput}
              />
              {titleError ? (
                <Text variant='bodySemibold' color='#fff' size='small' style={{ marginTop: spacing.xs }}>
                  {titleError}
                </Text>
              ) : null}
              <TextInput
                value={subtitleDraft ?? trip?.subtitle ?? ''}
                onChangeText={setSubtitleDraft}
                onBlur={() => saveSubtitle(subtitleDraft ?? trip?.subtitle ?? '')}
                placeholder='Add a description…'
                placeholderTextColor='rgba(255,255,255,0.55)'
                multiline
                style={styles.subtitleInput}
              />
              {subtitleError ? (
                <Text variant='bodySemibold' color='#fff' size='small' style={{ marginTop: spacing.xs }}>
                  {subtitleError}
                </Text>
              ) : null}
            </View>

            {countdown ? (
              <View style={styles.countdown}>
                <Text variant='display' size='count' color={colors.booking}>
                  {countdown.count}
                </Text>
                <Text size='label' color='rgba(255,255,255,0.8)'>
                  {countdown.label}
                </Text>
              </View>
            ) : null}
          </View>

          {trip ? (
            <View style={styles.datesRow}>
              <Text
                variant='bodyMedium'
                size='label'
                color='rgba(255,255,255,0.85)'
                style={{ marginBottom: spacing.sm }}
              >
                Trip dates
              </Text>
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <DateField label='Start' value={trip.start_date} onChange={changeStartDate} inverted />
                </View>
                <View style={{ flex: 1 }}>
                  <DateField
                    label='End'
                    value={trip.end_date}
                    onChange={changeEndDate}
                    minimumDate={trip.start_date}
                    inverted
                  />
                </View>
              </View>
              {datesError ? (
                <Text variant='bodySemibold' color='#fff' size='small' style={{ marginTop: spacing.sm }}>
                  {datesError}
                </Text>
              ) : null}

              {pendingDateChange ? (
                <View style={[styles.confirm, { borderColor: colors.line, backgroundColor: '#fff' }]}>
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

          {days.length > 0 ? (
            <View style={styles.heroStrip}>
              <DayStrip tripId={id ?? ''} days={days} destinations={destinations} />
              <DayStripLegend destinations={destinations} />
            </View>
          ) : null}
        </LinearGradient>

        {provider.available && provider.supports('auditTrip') ? (
          <View style={styles.auditRow}>
            <Button title='Check my trip' variant='ghost' onPress={checkTrip} loading={auditing} />
            {auditError ? (
              <Text color={colors.blocker} size='small' style={{ marginTop: spacing.xs }}>
                {auditError}
              </Text>
            ) : null}
          </View>
        ) : null}

        {visibleFlags.length > 0 ? (
          <View style={[styles.panel, { borderColor: colors.line }]}>
            <Text variant='bodyMedium' size='label' style={{ marginBottom: spacing.sm }}>
              Needs your attention
            </Text>
            <View style={{ gap: spacing.sm }}>
              {visibleFlags.map((flag) => {
                const severity = severityColors(colors, flag.severity)
                return (
                  <Pressable
                    key={flag.id}
                    accessibilityRole='button'
                    onPress={() => router.push({ pathname: '/trip/[id]/review', params: { id } })}
                    style={[styles.flagCard, { backgroundColor: severity.bg }]}
                  >
                    <Text size='label' color={severity.fg}>
                      {SEVERITY_LABELS[flag.severity] ?? flag.severity}
                    </Text>
                    <Text variant='bodyMedium' size='body' style={{ marginTop: spacing.xs }}>
                      {flag.title}
                    </Text>
                    <Text size='small' color={colors.soft} style={{ marginTop: spacing.xs }}>
                      {flag.body}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
            {flags.length > visibleFlags.length ? (
              <Text
                variant='bodyMedium'
                size='small'
                color={colors.soft}
                onPress={() => router.push({ pathname: '/trip/[id]/review', params: { id } })}
                style={{ marginTop: spacing.sm }}
              >
                See all {flags.length} in Review
              </Text>
            ) : null}
          </View>
        ) : null}

        {upNext ? (
          <View style={[styles.panel, { borderColor: colors.line }]}>
            <Text variant='bodyMedium' size='label' style={{ marginBottom: spacing.sm }}>
              Up next
            </Text>
            <Pressable
              accessibilityRole='button'
              onPress={() => router.push(`/trip/${id}/day/${upNext.day.id}`)}
              style={[styles.upNextCard, { borderLeftColor: upNextDestination?.accent ?? colors.line }]}
            >
              <Text variant='bodyMedium' size='body'>
                {upNextPlace ? upNextPlace.name : upNext.item.text}
              </Text>
              <Text size='small' color={colors.soft} style={{ marginTop: spacing.xs }}>
                {formatDateLong(upNext.day.date)}
                {upNextDestination ? ` · ${upNextDestination.name}` : ''}
              </Text>
            </Pressable>
          </View>
        ) : null}

        <View style={[styles.panel, { borderColor: colors.line }]}>
          <Text variant='bodyMedium' size='label' style={{ marginBottom: spacing.sm }}>
            Add a destination
          </Text>
          <DestinationSearchField
            onAdd={addDestination}
            placeholder={destinations.length === 0 ? 'Search a city or country' : 'Add another place'}
          />
          {destinationError ? (
            <Text color={colors.blocker} size='small' style={{ marginTop: spacing.sm }}>
              {destinationError}
            </Text>
          ) : null}

          {destinationGroups.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.destinationScrollRow}
              style={{ marginTop: spacing.sm }}
            >
              {destinationGroups.map(({ country, cities }) => (
                <View key={country.id} style={styles.destinationCluster}>
                  <View
                    style={[
                      styles.destinationTile,
                      { backgroundColor: country.accent },
                      highlightedDestinationId === country.id ? styles.destinationTileHighlighted : null,
                    ]}
                  >
                    <Text size='label' color='#fff' numberOfLines={2} style={styles.destinationTileLabel}>
                      {country.name}
                    </Text>
                  </View>
                  {cities.map((city) => (
                    <View
                      key={city.id}
                      style={[
                        styles.destinationTile,
                        styles.destinationTileCity,
                        { backgroundColor: city.accent },
                        highlightedDestinationId === city.id ? styles.destinationTileHighlighted : null,
                      ]}
                    >
                      <Text size='label' color='#fff' numberOfLines={2} style={styles.destinationTileLabel}>
                        {city.name}
                      </Text>
                    </View>
                  ))}
                </View>
              ))}
            </ScrollView>
          ) : null}
        </View>

        <View style={[styles.panel, { borderColor: colors.line }]}>
          <Text variant='bodyMedium' size='label' style={{ marginBottom: spacing.sm }}>
            Ideas
          </Text>
          <Text size='small' color={colors.soft} style={{ marginBottom: spacing.sm }}>
            Things worth doing that aren&apos;t on a day yet.
          </Text>

          <TextInput
            value={ideaTitle}
            onChangeText={setIdeaTitle}
            placeholder='Idea'
            placeholderTextColor={colors.soft}
            style={[styles.input, { flex: undefined, borderColor: colors.line, color: colors.ink, marginBottom: spacing.sm }]}
          />

          {places.length > 0 ? (
            <View style={[styles.chipRow, { marginBottom: spacing.sm }]}>
              {places.map((place) => {
                const selected = ideaPlaceId === place.id
                return (
                  <Pressable
                    key={place.id}
                    accessibilityRole='button'
                    accessibilityState={{ selected }}
                    onPress={() => setIdeaPlaceId(selected ? null : place.id)}
                    style={[
                      styles.chip,
                      { borderColor: colors.line, backgroundColor: selected ? colors.red : 'transparent' },
                    ]}
                  >
                    <Text size='small' color={selected ? '#fff' : colors.ink}>
                      {place.name}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          ) : null}

          <TextInput
            value={ideaNote}
            onChangeText={setIdeaNote}
            placeholder='Note (optional)'
            placeholderTextColor={colors.soft}
            multiline
            style={[
              styles.input,
              styles.noteInput,
              { flex: undefined, borderColor: colors.line, color: colors.ink, marginBottom: spacing.sm },
            ]}
          />

          <Button title='Add idea' onPress={addIdea} loading={addingIdea} disabled={!ideaTitle.trim()} />

          {ideaError ? (
            <Text color={colors.blocker} size='small' style={{ marginTop: spacing.sm }}>
              {ideaError}
            </Text>
          ) : null}

          {ideas.length > 0 ? (
            <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
              {ideas.map((idea) => {
                const linkedPlace = idea.place_id ? placesById.get(idea.place_id) : null
                return (
                  <View key={idea.id} style={[styles.ideaCard, { borderColor: colors.line }]}>
                    <Text variant='bodyMedium' size='body'>
                      {idea.title}
                    </Text>
                    {idea.note ? (
                      <Text size='small' color={colors.soft} style={{ marginTop: spacing.xs }}>
                        {idea.note}
                      </Text>
                    ) : null}
                    {linkedPlace ? (
                      <Text size='small' color={colors.soft} style={{ marginTop: spacing.xs }}>
                        {linkedPlace.name}
                      </Text>
                    ) : null}
                    <Button
                      title='Remove'
                      variant='ghost'
                      onPress={() => removeIdea(idea.id)}
                      accessibilityLabel={`Remove ${idea.title}`}
                      style={{ marginTop: spacing.sm, alignSelf: 'flex-start' }}
                    />
                  </View>
                )
              })}
            </View>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  hero: { marginHorizontal: -spacing.lg, paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.lg },
  heroHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroHeaderRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  avatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.15)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
  },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, marginTop: spacing.sm },
  titleInput: {
    fontFamily: fonts.display,
    fontSize: type.hero,
    lineHeight: type.hero * 1.05,
    color: '#fff',
    padding: 0,
  },
  subtitleInput: {
    fontFamily: fonts.body,
    fontSize: type.small,
    lineHeight: type.small * 1.4,
    color: 'rgba(255,255,255,0.9)',
    marginTop: spacing.xs,
    padding: 0,
  },
  countdown: { alignItems: 'center' },
  datesRow: { marginTop: spacing.md },
  heroStrip: { marginTop: spacing.md },
  auditRow: { paddingHorizontal: spacing.lg, marginTop: spacing.md, alignItems: 'flex-start' },
  panel: { marginBottom: spacing.lg, padding: spacing.md, borderWidth: 1, borderRadius: radius.panel },
  flagCard: { padding: spacing.md, borderRadius: radius.card },
  upNextCard: { padding: spacing.md, borderLeftWidth: 4, borderRadius: radius.card },
  row: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  input: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
    fontSize: 16,
  },
  noteInput: { minHeight: 80, paddingTop: spacing.sm, textAlignVertical: 'top' },
  confirm: {
    marginTop: spacing.sm,
    padding: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.card,
    gap: spacing.xs,
  },
  ideaCard: { padding: spacing.md, borderWidth: 1, borderRadius: radius.card },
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
  destinationScrollRow: { gap: spacing.md, paddingRight: spacing.md },
  destinationCluster: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  destinationTile: {
    width: 76,
    height: 76,
    borderRadius: radius.card,
    padding: spacing.xs,
    justifyContent: 'flex-end',
  },
  destinationTileCity: { width: 60, height: 60 },
  destinationTileHighlighted: { borderWidth: 2, borderColor: '#fff' },
  destinationTileLabel: { textAlign: 'left' },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.sm },
})
