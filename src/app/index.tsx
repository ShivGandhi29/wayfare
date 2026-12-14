import { useCallback, useRef, useState } from 'react'
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { router, useFocusEffect } from 'expo-router'
import { v4 as uuid } from 'uuid'

import { createDestination } from '@/db/mutations/destinations'
import { createTrip as createLocalTrip } from '@/db/mutations/trips'
import { getTrips, type LocalTripRow } from '@/db/queries/trips'
import { pullTrips } from '@/db/sync'
import { Button } from '@/design/button'
import { DateField } from '@/design/date-field'
import { DestinationSearchField, type DestinationSelection } from '@/design/destination-search'
import { GenerateTripButton } from '@/design/generate-trip'
import { SyncIndicator } from '@/design/sync-indicator'
import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { destinationAccents, minTouchTarget, radius, spacing } from '@/design/tokens'
import { useAuth } from '@/lib/auth-context'
import { formatDateLong, fromDateOnly, toDateOnly } from '@/lib/dates'
import { generateTripName } from '@/lib/trip-naming'
import { supabase } from '@/lib/supabase'
import { useSync } from '@/lib/sync-context'

type PendingCity = { id: string; name: string }
type PendingCountry = { id: string; countryCode: string; countryName: string; cities: PendingCity[] }

/**
 * The trip-naming rules only need a flat list of {name, countryCode,
 * countryName} -- a bare country contributes its own name, a country with
 * cities contributes one entry per city (the country is implied), same as
 * the flat shape this screen used before countries/cities were grouped.
 */
function flattenForNaming(countries: PendingCountry[]) {
  return countries.flatMap((country) =>
    country.cities.length === 0
      ? [{ name: country.countryName, countryCode: country.countryCode, countryName: country.countryName }]
      : country.cities.map((city) => ({ name: city.name, countryCode: country.countryCode, countryName: country.countryName }))
  )
}

export default function Trips() {
  const { colors } = useAppTheme()
  const { session, isPreview, exitPreviewMode } = useAuth()
  const { version } = useSync()
  const [trips, setTrips] = useState<LocalTripRow[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [pendingCountries, setPendingCountries] = useState<PendingCountry[]>([])
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // null while the name is still following the destinations (and dates) the
  // user picks -- once they type their own, this holds that value (even
  // '') and the name stops auto-updating, matching the "rename anytime"
  // flow it leads into.
  const [customName, setCustomName] = useState<string | null>(null)
  const [datesExpanded, setDatesExpanded] = useState(false)
  const [startDate, setStartDate] = useState<string | null>(null)
  const [endDate, setEndDate] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const generatedName = generateTripName(flattenForNaming(pendingCountries), startDate)
  const displayedName = customName ?? generatedName
  const datesInvalid = Boolean(startDate && endDate && endDate < startDate)
  const canCreate = pendingCountries.length > 0 && !datesInvalid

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

  function flashHighlight(id: string) {
    setHighlightedId(id)
    if (highlightTimer.current) clearTimeout(highlightTimer.current)
    highlightTimer.current = setTimeout(() => setHighlightedId((current) => (current === id ? null : current)), 900)
  }

  // Every destination is a country, with any picked cities nested under it --
  // picking a city never replaces its country; it just adds a sub-entry, and
  // a bare city pick (no country chosen yet) implicitly creates that
  // country's entry to nest under.
  function addPendingDestination(selection: DestinationSelection) {
    const country = pendingCountries.find((c) => c.countryCode === selection.countryCode)

    if (selection.level === 'country') {
      if (country) {
        flashHighlight(country.id)
        return
      }
      setPendingCountries((prev) => [
        ...prev,
        { id: uuid(), countryCode: selection.countryCode, countryName: selection.countryName, cities: [] },
      ])
      return
    }

    if (!country) {
      const cityId = uuid()
      setPendingCountries((prev) => [
        ...prev,
        {
          id: uuid(),
          countryCode: selection.countryCode,
          countryName: selection.countryName,
          cities: [{ id: cityId, name: selection.name }],
        },
      ])
      return
    }

    const duplicate = country.cities.find((city) => city.name.toLowerCase() === selection.name.toLowerCase())
    if (duplicate) {
      flashHighlight(duplicate.id)
      return
    }
    setPendingCountries((prev) =>
      prev.map((c) => (c.id === country.id ? { ...c, cities: [...c.cities, { id: uuid(), name: selection.name }] } : c))
    )
  }

  /** Removes a whole country (and its nested cities) if `id` matches one, otherwise just the one city it matches. */
  function removePendingDestination(id: string) {
    setPendingCountries((prev) =>
      prev.filter((c) => c.id !== id).map((c) => ({ ...c, cities: c.cities.filter((city) => city.id !== id) }))
    )
  }

  function moveCountry(id: string, direction: -1 | 1) {
    setPendingCountries((prev) => {
      const index = prev.findIndex((c) => c.id === id)
      const target = index + direction
      if (index === -1 || target < 0 || target >= prev.length) return prev
      const next = [...prev]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }

  function moveCity(countryId: string, cityId: string, direction: -1 | 1) {
    setPendingCountries((prev) =>
      prev.map((c) => {
        if (c.id !== countryId) return c
        const index = c.cities.findIndex((city) => city.id === cityId)
        const target = index + direction
        if (index === -1 || target < 0 || target >= c.cities.length) return c
        const cities = [...c.cities]
        ;[cities[index], cities[target]] = [cities[target], cities[index]]
        return { ...c, cities }
      })
    )
  }

  async function createTrip() {
    if (!session?.user || !canCreate) return
    const title = (customName ?? '').trim() || generateTripName(flattenForNaming(pendingCountries), startDate)
    if (!title) return
    setError(null)
    setCreating(true)

    const start = startDate ?? toDateOnly(new Date())
    const fallbackEnd = fromDateOnly(start)
    fallbackEnd.setUTCDate(fallbackEnd.getUTCDate() + 6)
    const end = endDate ?? toDateOnly(fallbackEnd)

    try {
      const id = await createLocalTrip({ title, startDate: start, endDate: end, ownerId: session.user.id })
      for (const country of pendingCountries) {
        const countryId = await createDestination({
          tripId: id,
          name: country.countryName,
          countryCode: country.countryCode,
          createdBy: session.user.id,
        })
        for (const city of country.cities) {
          await createDestination({
            tripId: id,
            name: city.name,
            countryCode: country.countryCode,
            parentId: countryId,
            createdBy: session.user.id,
          })
        }
      }
      setPendingCountries([])
      setCustomName(null)
      setStartDate(null)
      setEndDate(null)
      setDatesExpanded(false)
      // Straight into the new trip -- that's where day-by-day planning
      // happens, not back on this list.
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
          Where are you going?
        </Text>
        <DestinationSearchField
          onAdd={addPendingDestination}
          placeholder={pendingCountries.length === 0 ? 'Search a city or country' : 'Add another place'}
          autoFocus={pendingCountries.length === 0}
        />

        {pendingCountries.length > 0 ? (
          <>
            <View style={{ marginTop: spacing.sm }}>
              {pendingCountries.map((country, countryIndex) => (
                <View key={country.id}>
                  <View
                    style={[
                      styles.destinationRow,
                      { borderColor: colors.line },
                      highlightedId === country.id ? { borderColor: colors.red, backgroundColor: colors.panel } : null,
                    ]}
                  >
                    <View
                      style={[styles.chipDot, { backgroundColor: destinationAccents[countryIndex % destinationAccents.length] }]}
                    />
                    <Text size='body' style={{ flex: 1 }} numberOfLines={1}>
                      {country.countryName}
                    </Text>
                    <Pressable
                      accessibilityRole='button'
                      accessibilityLabel={`Move ${country.countryName} earlier`}
                      hitSlop={8}
                      disabled={countryIndex === 0}
                      onPress={() => moveCountry(country.id, -1)}
                      style={{ padding: spacing.xs, opacity: countryIndex === 0 ? 0.3 : 1 }}
                    >
                      <Ionicons name='chevron-up' size={18} color={colors.soft} />
                    </Pressable>
                    <Pressable
                      accessibilityRole='button'
                      accessibilityLabel={`Move ${country.countryName} later`}
                      hitSlop={8}
                      disabled={countryIndex === pendingCountries.length - 1}
                      onPress={() => moveCountry(country.id, 1)}
                      style={{ padding: spacing.xs, opacity: countryIndex === pendingCountries.length - 1 ? 0.3 : 1 }}
                    >
                      <Ionicons name='chevron-down' size={18} color={colors.soft} />
                    </Pressable>
                    <Pressable
                      accessibilityRole='button'
                      accessibilityLabel={`Remove ${country.countryName}`}
                      hitSlop={8}
                      onPress={() => removePendingDestination(country.id)}
                      style={{ padding: spacing.xs }}
                    >
                      <Ionicons name='close' size={18} color={colors.soft} />
                    </Pressable>
                  </View>

                  {country.cities.map((city, cityIndex) => (
                    <View
                      key={city.id}
                      style={[
                        styles.cityRow,
                        { borderColor: colors.line },
                        highlightedId === city.id ? { borderColor: colors.red, backgroundColor: colors.panel } : null,
                      ]}
                    >
                      <View
                        style={[
                          styles.citySwatch,
                          { backgroundColor: destinationAccents[countryIndex % destinationAccents.length] },
                        ]}
                      />
                      <Text size='small' style={{ flex: 1 }} numberOfLines={1}>
                        {city.name}
                      </Text>
                      <Pressable
                        accessibilityRole='button'
                        accessibilityLabel={`Move ${city.name} earlier`}
                        hitSlop={8}
                        disabled={cityIndex === 0}
                        onPress={() => moveCity(country.id, city.id, -1)}
                        style={{ padding: spacing.xs, opacity: cityIndex === 0 ? 0.3 : 1 }}
                      >
                        <Ionicons name='chevron-up' size={16} color={colors.soft} />
                      </Pressable>
                      <Pressable
                        accessibilityRole='button'
                        accessibilityLabel={`Move ${city.name} later`}
                        hitSlop={8}
                        disabled={cityIndex === country.cities.length - 1}
                        onPress={() => moveCity(country.id, city.id, 1)}
                        style={{ padding: spacing.xs, opacity: cityIndex === country.cities.length - 1 ? 0.3 : 1 }}
                      >
                        <Ionicons name='chevron-down' size={16} color={colors.soft} />
                      </Pressable>
                      <Pressable
                        accessibilityRole='button'
                        accessibilityLabel={`Remove ${city.name}`}
                        hitSlop={8}
                        onPress={() => removePendingDestination(city.id)}
                        style={{ padding: spacing.xs }}
                      >
                        <Ionicons name='close' size={16} color={colors.soft} />
                      </Pressable>
                    </View>
                  ))}
                </View>
              ))}
            </View>

            <Text variant='bodyMedium' size='label' style={{ marginTop: spacing.md, marginBottom: spacing.sm }}>
              Trip name
            </Text>
            <TextInput
              value={displayedName}
              onChangeText={setCustomName}
              placeholder='Trip name'
              placeholderTextColor={colors.soft}
              style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
            />
            {customName !== null ? (
              <Pressable onPress={() => setCustomName(null)} hitSlop={8} style={{ marginTop: spacing.xs }}>
                <Text size='small' color={colors.red}>
                  Use suggested name
                </Text>
              </Pressable>
            ) : null}

            {datesExpanded ? (
              <View style={{ marginTop: spacing.md }}>
                <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                  <View style={{ flex: 1 }}>
                    <DateField label='Start' value={startDate} onChange={setStartDate} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <DateField label='End' value={endDate} onChange={setEndDate} minimumDate={startDate ?? undefined} />
                  </View>
                </View>
                {datesInvalid ? (
                  <Text color={colors.blocker} size='small' style={{ marginTop: spacing.xs }}>
                    End date can’t be before start.
                  </Text>
                ) : null}
                <Pressable
                  onPress={() => {
                    setDatesExpanded(false)
                    setStartDate(null)
                    setEndDate(null)
                  }}
                  hitSlop={8}
                  style={{ marginTop: spacing.xs }}
                >
                  <Text size='small' color={colors.soft}>
                    Not sure yet
                  </Text>
                </Pressable>
              </View>
            ) : (
              <Pressable onPress={() => setDatesExpanded(true)} hitSlop={8} style={{ marginTop: spacing.md }}>
                <Text size='small' color={colors.red}>
                  + Add dates (optional)
                </Text>
              </Pressable>
            )}

            <Button
              title='Create trip'
              onPress={createTrip}
              loading={creating}
              disabled={!canCreate}
              style={{ marginTop: spacing.md }}
            />
          </>
        ) : (
          <Button title='Create trip' onPress={createTrip} disabled style={{ marginTop: spacing.md }} />
        )}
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
  destinationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.card,
    minHeight: minTouchTarget,
    marginBottom: spacing.xs,
  },
  chipDot: { width: 24, height: 24, borderRadius: 7 },
  citySwatch: { width: 18, height: 18, borderRadius: 5 },
  cityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginLeft: spacing.lg,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.card,
    minHeight: minTouchTarget - 8,
    marginBottom: spacing.xs,
  },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
    fontSize: 16,
  },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.sm },
  tripRow: { padding: spacing.md, borderWidth: 1, borderRadius: radius.card, gap: spacing.hairline },
})
