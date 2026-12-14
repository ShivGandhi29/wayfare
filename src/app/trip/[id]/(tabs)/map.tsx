import { useCallback, useEffect, useMemo, useState } from 'react'
import { Linking, Pressable, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { router, useFocusEffect, useGlobalSearchParams } from 'expo-router'

import { getDestinations, type LocalDestinationRow } from '@/db/queries/destinations'
import { getPlaceDayReferences, type PlaceDayReference } from '@/db/queries/day-items'
import { getPlaces, type LocalPlaceRow, type PlaceCategory } from '@/db/queries/places'
import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { radius, spacing } from '@/design/tokens'
import { formatDateLong } from '@/lib/dates'
import { useSync, useTripSync } from '@/lib/sync-context'

// Same URL formulas as places.tsx -- duplicated rather than imported since
// places.tsx doesn't export them (they're file-local there); keep both in
// sync if the artifact's own formulas ever change.
function googleMapsUrl(query: string) {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query)
}
function googleSearchUrl(query: string) {
  return 'https://www.google.com/search?q=' + encodeURIComponent(query)
}
function amapUrl(keyword: string, city: string) {
  return 'https://uri.amap.com/search?keyword=' + encodeURIComponent(keyword) + '&city=' + encodeURIComponent(city) + '&src=trip'
}

// Distinct from destination accents -- a pin's color here is about what
// kind of place it is, not which destination it belongs to (the chip row
// above the canvas already encodes destination).
const PLACE_CATEGORY_COLORS: Record<PlaceCategory, string> = {
  stay: '#5a4bb5',
  sight: '#c4161f',
  food: '#e0761c',
  night: '#2f5fa3',
  daytrip: '#2f7d4a',
  transit: '#6b5d60',
  shop: '#8a5a2b',
  tech: '#0b5d66',
  other: '#6b5d60',
}

// Arbitrary px-per-projected-degree so places even within one city spread
// out visibly on screen -- this is a schematic renderer (no real map
// tiles), not a true-to-scale one, so the exact constant doesn't matter as
// long as it's consistent between the world-building and scale-bar math
// below.
const WORLD_SCALE = 6000
const PIN_PAD = 50
const KM_PER_DEGREE = 111.32

type PlottedPlace = LocalPlaceRow & { x: number; y: number }

function buildWorld(places: LocalPlaceRow[]) {
  const plottable = places.filter((p) => p.lat !== null && p.lng !== null) as (LocalPlaceRow & {
    lat: number
    lng: number
  })[]
  if (plottable.length === 0) return null

  const avgLat = plottable.reduce((sum, p) => sum + p.lat, 0) / plottable.length
  const cosLat = Math.cos((avgLat * Math.PI) / 180) || 1
  const projected = plottable.map((p) => ({ place: p, px: p.lng * cosLat, py: -p.lat }))
  const xs = projected.map((p) => p.px)
  const ys = projected.map((p) => p.py)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)

  const points: PlottedPlace[] = projected.map(({ place, px, py }) => ({
    ...place,
    x: (px - minX) * WORLD_SCALE + PIN_PAD,
    y: (py - minY) * WORLD_SCALE + PIN_PAD,
  }))

  return {
    points,
    width: Math.max((maxX - minX) * WORLD_SCALE + PIN_PAD * 2, PIN_PAD * 2),
    height: Math.max((maxY - minY) * WORLD_SCALE + PIN_PAD * 2, PIN_PAD * 2),
    kmPerWorldPx: (KM_PER_DEGREE * cosLat) / WORLD_SCALE,
  }
}

export default function TripMap() {
  // See places.tsx for why this is useGlobalSearchParams, not
  // useLocalSearchParams, now that every tab is a Tabs leaf.
  const { id, focus } = useGlobalSearchParams<{ id: string; focus?: string }>()
  const { colors } = useAppTheme()
  const { version } = useSync()
  useTripSync(id)

  const [destinations, setDestinations] = useState<LocalDestinationRow[]>([])
  const [places, setPlaces] = useState<LocalPlaceRow[]>([])
  const [dayReferences, setDayReferences] = useState<PlaceDayReference[]>([])
  const [selectedDestination, setSelectedDestination] = useState<string | null>(null)
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null)
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 })

  const scale = useSharedValue(1)
  const savedScale = useSharedValue(1)
  const translateX = useSharedValue(0)
  const translateY = useSharedValue(0)
  const savedTranslateX = useSharedValue(0)
  const savedTranslateY = useSharedValue(0)

  // Mutating scale.value doesn't itself trigger a React re-render, so the
  // scale bar's label (plain JS text, not an animated prop) needs this
  // bridge to stay in sync with pinch/zoom/fit instead of freezing at
  // whatever it read on the last unrelated render.
  const [displayScale, setDisplayScale] = useState(1)
  useAnimatedReaction(
    () => scale.value,
    (current, previous) => {
      if (current !== previous) runOnJS(setDisplayScale)(current)
    }
  )

  const load = useCallback(async () => {
    if (!id) return
    const fetchedDestinations = await getDestinations(id)
    setDestinations(fetchedDestinations)
    setSelectedDestination((prev) => prev ?? fetchedDestinations[0]?.id ?? null)
    setPlaces(await getPlaces(id))
    setDayReferences(await getPlaceDayReferences(id))
  }, [id])

  useFocusEffect(
    useCallback(() => {
      load()
      // eslint-disable-next-line react-hooks/exhaustive-deps -- version is a deliberate extra trigger, not a missing read
    }, [load, version])
  )

  // Deep link from a place card's "On map" link: jump to that place's own
  // destination and open its sheet, once on mount/when the places list and
  // focus param are both available.
  useEffect(() => {
    if (!focus || places.length === 0) return
    const place = places.find((p) => p.id === focus)
    if (!place) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- this effect exists specifically to react to the focus param + async-loaded places list landing together, not a derivable render-time value
    setSelectedDestination(place.destination_id)
    setSelectedPlaceId(place.id)
  }, [focus, places])

  const destinationsById = useMemo(() => new Map(destinations.map((d) => [d.id, d])), [destinations])
  const selectedPlaces = useMemo(
    () => places.filter((p) => p.destination_id === selectedDestination),
    [places, selectedDestination]
  )
  const world = useMemo(() => buildWorld(selectedPlaces), [selectedPlaces])
  const unplottedPlaces = useMemo(() => selectedPlaces.filter((p) => p.lat === null || p.lng === null), [
    selectedPlaces,
  ])
  const selectedPlace = selectedPlaceId ? (places.find((p) => p.id === selectedPlaceId) ?? null) : null
  const selectedPlaceDestination = selectedPlace ? destinationsById.get(selectedPlace.destination_id ?? '') : null
  const selectedPlaceDays = selectedPlace ? dayReferences.filter((r) => r.place_id === selectedPlace.id) : []

  const fitToCanvas = useCallback(
    (animated: boolean) => {
      if (!world || canvasSize.width === 0 || canvasSize.height === 0) return
      const fit = Math.min(canvasSize.width / world.width, canvasSize.height / world.height) * 0.85
      const clamped = Math.min(Math.max(fit, 0.15), 3)
      const tx = (canvasSize.width - world.width * clamped) / 2
      const ty = (canvasSize.height - world.height * clamped) / 2
      // Reanimated SharedValues are mutated via .value by design -- this
      // lint rule doesn't know that pattern and flags every assignment
      // below as if `scale`/`translateX`/`translateY` were plain hook
      // return values.
      /* eslint-disable react-hooks/immutability */
      if (animated) {
        scale.value = withTiming(clamped)
        translateX.value = withTiming(tx)
        translateY.value = withTiming(ty)
      } else {
        scale.value = clamped
        translateX.value = tx
        translateY.value = ty
      }
      /* eslint-enable react-hooks/immutability */
    },
    [world, canvasSize, scale, translateX, translateY]
  )

  useEffect(() => {
    fitToCanvas(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-fit whenever the destination's point set or the viewport size changes, not on every fitToCanvas identity change
  }, [world, canvasSize])

  // Same SharedValue-mutation pattern as fitToCanvas above -- see its
  // comment for why react-hooks/immutability is disabled around these.
  /* eslint-disable react-hooks/immutability */
  const panGesture = Gesture.Pan()
    .minDistance(4)
    .onStart(() => {
      savedTranslateX.value = translateX.value
      savedTranslateY.value = translateY.value
    })
    .onUpdate((e) => {
      translateX.value = savedTranslateX.value + e.translationX
      translateY.value = savedTranslateY.value + e.translationY
    })

  const pinchGesture = Gesture.Pinch()
    .onStart(() => {
      savedScale.value = scale.value
    })
    .onUpdate((e) => {
      scale.value = Math.min(Math.max(savedScale.value * e.scale, 0.15), 4)
    })
  /* eslint-enable react-hooks/immutability */

  const composedGesture = Gesture.Simultaneous(panGesture, pinchGesture)

  const canvasStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }, { translateY: translateY.value }, { scale: scale.value }],
  }))

  function zoomBy(factor: number) {
    // eslint-disable-next-line react-hooks/immutability -- see fitToCanvas's comment above
    scale.value = withTiming(Math.min(Math.max(scale.value * factor, 0.15), 4))
  }

  const scaleBarKm = world ? ((80 * world.kmPerWorldPx) / Math.max(displayScale, 0.0001)).toFixed(1) : null

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]} edges={['top', 'left', 'right']}>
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
          Map
        </Text>
      </View>

      {destinations.length === 0 ? (
        <Text color={colors.soft} style={{ padding: spacing.lg, textAlign: 'center' }}>
          Add a destination on the trip overview before using the map.
        </Text>
      ) : (
        <>
          <View style={[styles.chipRow, { paddingHorizontal: spacing.lg }]}>
            {destinations.map((d) => {
              const selected = selectedDestination === d.id
              return (
                <Pressable
                  key={d.id}
                  accessibilityRole='button'
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setSelectedDestination(d.id)
                    setSelectedPlaceId(null)
                  }}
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

          {unplottedPlaces.length > 0 ? (
            <Text
              size='label'
              color={colors.soft}
              style={{ paddingHorizontal: spacing.lg, marginTop: spacing.xs }}
            >
              Not shown on the map (no coordinates): {unplottedPlaces.map((p) => p.name).join(', ')}
            </Text>
          ) : null}

          <View
            style={styles.canvasWrap}
            onLayout={(e) => setCanvasSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
          >
            {world ? (
              <GestureDetector gesture={composedGesture}>
                <Animated.View style={[{ width: world.width, height: world.height }, canvasStyle]}>
                  {world.points.map((point) => (
                    <Pressable
                      key={point.id}
                      hitSlop={10}
                      onPress={() => setSelectedPlaceId(point.id)}
                      style={[
                        styles.pin,
                        {
                          left: point.x - 10,
                          top: point.y - 10,
                          backgroundColor: PLACE_CATEGORY_COLORS[point.category],
                          borderColor: selectedPlaceId === point.id ? colors.ink : '#fff',
                          borderWidth: selectedPlaceId === point.id ? 3 : 2,
                        },
                      ]}
                    />
                  ))}
                </Animated.View>
              </GestureDetector>
            ) : (
              <Text color={colors.soft} style={{ padding: spacing.lg, textAlign: 'center' }}>
                No places with coordinates for this destination yet.
              </Text>
            )}

            {world ? (
              <View style={styles.zoomControls}>
                <Pressable
                  onPress={() => zoomBy(1.4)}
                  style={[styles.zoomButton, { borderColor: colors.line, backgroundColor: colors.bg }]}
                >
                  <Text size='body' color={colors.ink}>
                    +
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => zoomBy(1 / 1.4)}
                  style={[styles.zoomButton, { borderColor: colors.line, backgroundColor: colors.bg }]}
                >
                  <Text size='body' color={colors.ink}>
                    −
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => fitToCanvas(true)}
                  style={[styles.zoomButton, { borderColor: colors.line, backgroundColor: colors.bg }]}
                >
                  <Text size='label' color={colors.ink}>
                    Fit
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {world && scaleBarKm ? (
              <View style={styles.scaleBar}>
                <View style={[styles.scaleBarLine, { backgroundColor: colors.ink }]} />
                <Text size='label' color={colors.soft}>
                  {scaleBarKm} km
                </Text>
              </View>
            ) : null}
          </View>

          {selectedPlace ? (
            <View style={[styles.sheet, { backgroundColor: colors.panel, borderColor: colors.line }]}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }}>
                <View style={{ flex: 1 }}>
                  <Text variant='bodyMedium' size='body'>
                    {selectedPlace.name}
                  </Text>
                  {selectedPlace.local_name ? (
                    <Text variant='local' size='small' color={colors.soft}>
                      {selectedPlace.local_name}
                    </Text>
                  ) : null}
                  <Text size='label' color={colors.soft}>
                    {selectedPlaceDestination?.name}
                  </Text>
                </View>
                <Text size='small' color={colors.soft} onPress={() => setSelectedPlaceId(null)}>
                  Close
                </Text>
              </View>

              {selectedPlace.note ? (
                <Text size='small' color={colors.soft} style={{ marginTop: spacing.xs }}>
                  {selectedPlace.note}
                </Text>
              ) : null}

              <View style={[styles.chipRow, { marginTop: spacing.sm, paddingHorizontal: 0 }]}>
                {(() => {
                  const query =
                    selectedPlace.maps_query || `${selectedPlace.name} ${selectedPlaceDestination?.name ?? ''}`
                  const showAmap = Boolean(selectedPlace.local_name && selectedPlaceDestination?.local_name)
                  return (
                    <>
                      <Text size='small' color={colors.red} onPress={() => Linking.openURL(googleMapsUrl(query))}>
                        Google Maps
                      </Text>
                      <Text size='small' color={colors.soft}>
                        ·
                      </Text>
                      <Text size='small' color={colors.red} onPress={() => Linking.openURL(googleSearchUrl(query))}>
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
                              Linking.openURL(amapUrl(selectedPlace.local_name!, selectedPlaceDestination!.local_name!))
                            }
                          >
                            Amap
                          </Text>
                        </>
                      ) : null}
                    </>
                  )
                })()}
              </View>

              {selectedPlaceDays.length > 0 ? (
                <View style={{ marginTop: spacing.sm }}>
                  <Text size='label' color={colors.soft}>
                    On your plan
                  </Text>
                  {selectedPlaceDays.map((ref, i) => (
                    <Text key={`${ref.place_id}-${ref.date}-${i}`} size='small' color={colors.soft}>
                      {formatDateLong(ref.date)}
                      {ref.headline ? ` — ${ref.headline}` : ''}
                    </Text>
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}
        </>
      )}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: spacing.md, paddingTop: spacing.lg },
  titleBlock: { paddingHorizontal: spacing.lg, marginBottom: spacing.sm, gap: spacing.hairline },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.tight,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.chip,
    minHeight: 36,
  },
  chipDot: { width: 8, height: 8, borderRadius: 4 },
  canvasWrap: { flex: 1, overflow: 'hidden', margin: spacing.md, borderRadius: radius.panel },
  pin: { position: 'absolute', width: 20, height: 20, borderRadius: 10 },
  zoomControls: { position: 'absolute', right: spacing.sm, bottom: spacing.sm, gap: spacing.xs },
  zoomButton: {
    width: 36,
    height: 36,
    borderRadius: radius.card,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scaleBar: { position: 'absolute', left: spacing.sm, bottom: spacing.sm, gap: spacing.hairline },
  scaleBarLine: { width: 80, height: 2 },
  sheet: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.md,
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: radius.panel,
  },
})
