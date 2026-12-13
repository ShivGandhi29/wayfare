import { useCallback, useMemo, useState } from 'react'
import { Linking, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useFocusEffect, useGlobalSearchParams } from 'expo-router'

import { createPlace, deletePlace } from '@/db/mutations/places'
import { getDestinations, type LocalDestinationRow } from '@/db/queries/destinations'
import { getPlaces, type LocalPlaceRow, type PlaceCategory } from '@/db/queries/places'
import { Button } from '@/design/button'
import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { minTouchTarget, radius, spacing } from '@/design/tokens'
import { useAuth } from '@/lib/auth-context'
import { useSync, useTripSync } from '@/lib/sync-context'

// Matches prototype/index.html's CATS map, plus shop/other/tech which the
// prototype's sample data never needed but the Postgres enum already has.
const CATEGORY_LABELS: Record<PlaceCategory, string> = {
  stay: 'Where you stay',
  sight: 'Sights',
  food: 'Food',
  night: 'Nightlife',
  daytrip: 'Day trip',
  transit: 'Getting around',
  shop: 'Shopping',
  tech: 'Tech & robots',
  other: 'Other',
}
const CATEGORY_ORDER = Object.keys(CATEGORY_LABELS) as PlaceCategory[]

// Same URL formulas as the reference artifact's g()/s()/am() helpers.
function googleMapsUrl(query: string) {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query)
}
function googleSearchUrl(query: string) {
  return 'https://www.google.com/search?q=' + encodeURIComponent(query)
}
function amapUrl(keyword: string, city: string) {
  return 'https://uri.amap.com/search?keyword=' + encodeURIComponent(keyword) + '&city=' + encodeURIComponent(city) + '&src=trip'
}

export default function Places() {
  // useLocalSearchParams doesn't reliably carry the ancestor trip/[id]
  // segment here: this screen is a Tabs leaf (trip/[id]/(tabs)/places),
  // and the local params only line up once the global URL has fully
  // matched this exact leaf. Switching to this tab via the tab bar (rather
  // than a fresh URL navigation) left `id` empty. useGlobalSearchParams
  // reads the whole matched URL regardless of which leaf is focused.
  const { id } = useGlobalSearchParams<{ id: string }>()
  const { colors } = useAppTheme()
  const { session } = useAuth()
  const { version } = useSync()
  useTripSync(id)

  const [destinations, setDestinations] = useState<LocalDestinationRow[]>([])
  const [places, setPlaces] = useState<LocalPlaceRow[]>([])

  const [search, setSearch] = useState('')
  const [filterDestination, setFilterDestination] = useState<string | null>(null)

  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [addDestination, setAddDestination] = useState<string | null>(null)
  const [category, setCategory] = useState<PlaceCategory>('sight')
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Progressive disclosure: these five columns already exist on the table
  // (see src/db/schema.ts) but most places never need them, so they stay
  // behind a closed-by-default section rather than crowding the fast
  // name/destination/category/note path.
  const [showMore, setShowMore] = useState(false)
  const [localName, setLocalName] = useState('')
  const [lat, setLat] = useState('')
  const [lng, setLng] = useState('')
  const [mapsQuery, setMapsQuery] = useState('')
  const [bookingHint, setBookingHint] = useState('')
  const [externalUrl, setExternalUrl] = useState('')

  const load = useCallback(async () => {
    if (!id) return
    const fetchedDestinations = await getDestinations(id)
    setDestinations(fetchedDestinations)
    setAddDestination((prev) => prev ?? fetchedDestinations[0]?.id ?? null)
    setPlaces(await getPlaces(id))
  }, [id])

  useFocusEffect(
    useCallback(() => {
      load()
      // eslint-disable-next-line react-hooks/exhaustive-deps -- version is a deliberate extra trigger, not a missing read
    }, [load, version])
  )

  async function addPlace() {
    const trimmed = name.trim()
    if (!trimmed || !addDestination || !session?.user || !id) return
    setError(null)
    setAdding(true)
    try {
      const parsedLat = lat.trim() ? Number(lat) : null
      const parsedLng = lng.trim() ? Number(lng) : null
      await createPlace({
        tripId: id,
        destinationId: addDestination,
        name: trimmed,
        category,
        note: note.trim(),
        localName: localName.trim(),
        lat: parsedLat !== null && !Number.isNaN(parsedLat) ? parsedLat : null,
        lng: parsedLng !== null && !Number.isNaN(parsedLng) ? parsedLng : null,
        mapsQuery: mapsQuery.trim(),
        bookingHint: bookingHint.trim(),
        externalUrl: externalUrl.trim(),
        createdBy: session.user.id,
      })
      setName('')
      setNote('')
      setLocalName('')
      setLat('')
      setLng('')
      setMapsQuery('')
      setBookingHint('')
      setExternalUrl('')
      setShowMore(false)
      await load()
    } catch (e) {
      setError(String(e))
    } finally {
      setAdding(false)
    }
  }

  async function removePlace(placeId: string) {
    setError(null)
    try {
      await deletePlace(placeId)
      await load()
    } catch (e) {
      setError(String(e))
    }
  }

  // Grouped destination -> category -> places, same shape as the
  // prototype's screenPlaces(): a heading per destination, a section per
  // category underneath it, skipping anything the search/filter excludes.
  const grouped = useMemo(() => {
    const query = search.trim().toLowerCase()
    const visible = places.filter((p) => {
      if (filterDestination && p.destination_id !== filterDestination) return false
      if (!query) return true
      return p.name.toLowerCase().includes(query) || (p.local_name ?? '').toLowerCase().includes(query)
    })

    return destinations
      .map((destination) => {
        const byCategory = CATEGORY_ORDER.map((cat) => ({
          category: cat,
          items: visible.filter((p) => p.destination_id === destination.id && p.category === cat),
        })).filter((group) => group.items.length > 0)
        return { destination, byCategory }
      })
      .filter((group) => group.byCategory.length > 0)
  }, [places, destinations, search, filterDestination])

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
      <ScrollView contentContainerStyle={styles.list}>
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
            Places
          </Text>
        </View>

        {destinations.length === 0 ? (
          <Text color={colors.soft} style={{ padding: spacing.lg, textAlign: 'center' }}>
            Add a destination on the trip overview before adding places.
          </Text>
        ) : (
          <>
            <View style={[styles.panel, { borderColor: colors.line }]}>
              <Text variant='bodyMedium' size='label' style={{ marginBottom: spacing.sm }}>
                Add a place
              </Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder='Name'
                placeholderTextColor={colors.soft}
                style={[styles.input, { borderColor: colors.line, color: colors.ink, marginBottom: spacing.sm }]}
              />

              <Text size='small' color={colors.soft} style={{ marginBottom: spacing.xs }}>
                Destination
              </Text>
              <View style={[styles.chipRow, { marginBottom: spacing.sm }]}>
                {destinations.map((d) => {
                  const selected = addDestination === d.id
                  return (
                    <Pressable
                      key={d.id}
                      accessibilityRole='button'
                      accessibilityState={{ selected }}
                      onPress={() => setAddDestination(d.id)}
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

              <Text size='small' color={colors.soft} style={{ marginBottom: spacing.xs }}>
                Category
              </Text>
              <View style={[styles.chipRow, { marginBottom: spacing.sm }]}>
                {CATEGORY_ORDER.map((cat) => {
                  const selected = category === cat
                  return (
                    <Pressable
                      key={cat}
                      accessibilityRole='button'
                      accessibilityState={{ selected }}
                      onPress={() => setCategory(cat)}
                      style={[
                        styles.chip,
                        { borderColor: colors.line, backgroundColor: selected ? colors.red : 'transparent' },
                      ]}
                    >
                      <Text size='small' color={selected ? '#fff' : colors.ink}>
                        {CATEGORY_LABELS[cat]}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>

              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder='Note (optional)'
                placeholderTextColor={colors.soft}
                multiline
                style={[
                  styles.input,
                  styles.noteInput,
                  { borderColor: colors.line, color: colors.ink, marginBottom: spacing.sm },
                ]}
              />

              <Text
                variant='bodyMedium'
                size='label'
                color={colors.soft}
                onPress={() => setShowMore((v) => !v)}
                style={{ marginBottom: spacing.sm }}
              >
                {showMore ? '▾ Hide more details' : '▸ More details (optional)'}
              </Text>

              {showMore ? (
                <View style={{ marginBottom: spacing.sm, gap: spacing.sm }}>
                  <TextInput
                    value={localName}
                    onChangeText={setLocalName}
                    placeholder='Local name (e.g. 恒大解放碑中心)'
                    placeholderTextColor={colors.soft}
                    style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
                  />
                  <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                    <TextInput
                      value={lat}
                      onChangeText={setLat}
                      placeholder='Latitude'
                      placeholderTextColor={colors.soft}
                      keyboardType='numbers-and-punctuation'
                      style={[styles.input, { flex: 1, borderColor: colors.line, color: colors.ink }]}
                    />
                    <TextInput
                      value={lng}
                      onChangeText={setLng}
                      placeholder='Longitude'
                      placeholderTextColor={colors.soft}
                      keyboardType='numbers-and-punctuation'
                      style={[styles.input, { flex: 1, borderColor: colors.line, color: colors.ink }]}
                    />
                  </View>
                  <TextInput
                    value={mapsQuery}
                    onChangeText={setMapsQuery}
                    placeholder='Maps search query (defaults to name + destination)'
                    placeholderTextColor={colors.soft}
                    style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
                  />
                  <TextInput
                    value={bookingHint}
                    onChangeText={setBookingHint}
                    placeholder='Booking hint (e.g. "Book now")'
                    placeholderTextColor={colors.soft}
                    style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
                  />
                  <TextInput
                    value={externalUrl}
                    onChangeText={setExternalUrl}
                    placeholder='External URL (optional)'
                    placeholderTextColor={colors.soft}
                    autoCapitalize='none'
                    style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
                  />
                </View>
              ) : null}

              <Button title='Add place' onPress={addPlace} loading={adding} disabled={!name.trim()} />

              {error ? (
                <Text color={colors.blocker} size='small' style={{ marginTop: spacing.sm }}>
                  {error}
                </Text>
              ) : null}
            </View>

            <View style={styles.search}>
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder='Search places'
                placeholderTextColor={colors.soft}
                style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
              />
            </View>
            <View style={styles.chipRow}>
              <Pressable
                accessibilityRole='button'
                accessibilityState={{ selected: filterDestination === null }}
                onPress={() => setFilterDestination(null)}
                style={[
                  styles.chip,
                  {
                    borderColor: colors.line,
                    backgroundColor: filterDestination === null ? colors.ink : 'transparent',
                  },
                ]}
              >
                <Text size='small' color={filterDestination === null ? colors.bg : colors.ink}>
                  All
                </Text>
              </Pressable>
              {destinations.map((d) => {
                const selected = filterDestination === d.id
                return (
                  <Pressable
                    key={d.id}
                    accessibilityRole='button'
                    accessibilityState={{ selected }}
                    onPress={() => setFilterDestination(selected ? null : d.id)}
                    style={[styles.chip, { borderColor: d.accent, backgroundColor: selected ? d.accent : 'transparent' }]}
                  >
                    {selected ? null : <View style={[styles.chipDot, { backgroundColor: d.accent }]} />}
                    <Text size='small' color={selected ? '#fff' : colors.ink}>
                      {d.name}
                    </Text>
                  </Pressable>
                )
              })}
            </View>

            {grouped.length === 0 ? (
              <Text color={colors.soft} style={{ padding: spacing.lg, textAlign: 'center' }}>
                No places yet.
              </Text>
            ) : (
              grouped.map(({ destination, byCategory }) => (
                <View key={destination.id} style={styles.destinationBlock}>
                  <Text variant='bodySemibold' size='body' style={{ color: destination.accent }}>
                    {destination.name}
                  </Text>
                  {byCategory.map(({ category: cat, items }) => (
                    <View key={cat} style={{ marginTop: spacing.sm }}>
                      <Text size='label' color={colors.soft} style={{ marginBottom: spacing.xs }}>
                        {CATEGORY_LABELS[cat]}
                      </Text>
                      <View style={{ gap: spacing.sm }}>
                        {items.map((place) => {
                          const query = place.maps_query || `${place.name} ${destination.name}`
                          const showAmap = Boolean(place.local_name && destination.local_name)
                          const hasCoords = place.lat !== null && place.lng !== null
                          return (
                            <View
                              key={place.id}
                              style={[
                                styles.placeCard,
                                { borderColor: colors.line, borderLeftColor: destination.accent },
                              ]}
                            >
                              <View style={styles.placeCardHeader}>
                                <View style={{ flex: 1 }}>
                                  <Text variant='bodyMedium' size='body'>
                                    {place.name}
                                  </Text>
                                  {place.local_name ? (
                                    <Text variant='local' size='small' color={colors.soft}>
                                      {place.local_name}
                                    </Text>
                                  ) : null}
                                </View>
                                {place.booking_hint ? (
                                  <View style={[styles.badge, { backgroundColor: colors.booking }]}>
                                    <Text size='label' color={colors.bookingInk}>
                                      {place.booking_hint}
                                    </Text>
                                  </View>
                                ) : null}
                              </View>

                              {place.note ? (
                                <Text size='small' color={colors.soft} style={{ marginTop: spacing.xs }}>
                                  {place.note}
                                </Text>
                              ) : null}

                              <View style={[styles.chipRow, { marginTop: spacing.sm, marginBottom: 0 }]}>
                                <Text
                                  size='small'
                                  color={colors.red}
                                  onPress={() => Linking.openURL(googleMapsUrl(query))}
                                >
                                  Google Maps
                                </Text>
                                <Text size='small' color={colors.soft}>
                                  ·
                                </Text>
                                <Text
                                  size='small'
                                  color={colors.red}
                                  onPress={() => Linking.openURL(googleSearchUrl(query))}
                                >
                                  Google Search
                                </Text>
                                {showAmap ? (
                                  <>
                                    <Text size='small' color={colors.soft}>
                                      ·
                                    </Text>
                                    <Text
                                      size='small'
                                      color={colors.red}
                                      onPress={() =>
                                        Linking.openURL(amapUrl(place.local_name!, destination.local_name!))
                                      }
                                    >
                                      Amap
                                    </Text>
                                  </>
                                ) : null}
                              </View>

                              {hasCoords ? (
                                <Text
                                  size='small'
                                  color={colors.red}
                                  onPress={() => router.push(`/trip/${id}/map?focus=${place.id}`)}
                                  style={{ marginTop: spacing.xs }}
                                >
                                  On map
                                </Text>
                              ) : null}

                              <Button
                                title='Remove'
                                variant='ghost'
                                onPress={() => removePlace(place.id)}
                                accessibilityLabel={`Remove ${place.name}`}
                                style={{ marginTop: spacing.sm, alignSelf: 'flex-start' }}
                              />
                            </View>
                          )
                        })}
                      </View>
                    </View>
                  ))}
                </View>
              ))
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: spacing.md, paddingTop: spacing.lg },
  titleBlock: { paddingHorizontal: spacing.lg, marginBottom: spacing.sm, gap: spacing.hairline },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  panel: { marginBottom: spacing.md, padding: spacing.md, borderWidth: 1, borderRadius: radius.panel },
  search: { marginBottom: spacing.sm },
  input: {
    minHeight: minTouchTarget,
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
    fontSize: 16,
  },
  noteInput: { minHeight: 80, paddingTop: spacing.sm, textAlignVertical: 'top' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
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
  destinationBlock: { marginBottom: spacing.lg },
  placeCard: {
    padding: spacing.md,
    borderWidth: 1,
    borderLeftWidth: 4,
    borderRadius: radius.card,
  },
  placeCardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  badge: { paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.chip },
})
