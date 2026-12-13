import { useCallback, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useFocusEffect, useGlobalSearchParams } from 'expo-router'

import { createBooking, deleteBooking } from '@/db/mutations/bookings'
import { getBookings, type BookingKind, type LocalBookingRow } from '@/db/queries/bookings'
import { getPlaces, type LocalPlaceRow } from '@/db/queries/places'
import { Button } from '@/design/button'
import { DateField } from '@/design/date-field'
import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { minTouchTarget, radius, spacing } from '@/design/tokens'
import { useAuth } from '@/lib/auth-context'
import { useSync, useTripSync } from '@/lib/sync-context'

const BOOKING_KIND_LABELS: Record<BookingKind, string> = {
  flight: 'Flights',
  train: 'Trains',
  bus: 'Buses',
  ferry: 'Ferries',
  hotel: 'Hotels',
  tour: 'Tours',
  ticket: 'Tickets',
  other: 'Other',
}
const BOOKING_KIND_ORDER = Object.keys(BOOKING_KIND_LABELS) as BookingKind[]

export default function Bookings() {
  // See places.tsx for why this is useGlobalSearchParams, not
  // useLocalSearchParams, now that every tab is a Tabs leaf.
  const { id } = useGlobalSearchParams<{ id: string }>()
  const { colors } = useAppTheme()
  const { session } = useAuth()
  const { version } = useSync()
  useTripSync(id)

  const [bookings, setBookings] = useState<LocalBookingRow[]>([])
  const [places, setPlaces] = useState<LocalPlaceRow[]>([])

  const [kind, setKind] = useState<BookingKind>('flight')
  const [title, setTitle] = useState('')
  const [operator, setOperator] = useState('')
  const [reference, setReference] = useState('')
  const [fromLabel, setFromLabel] = useState('')
  const [toLabel, setToLabel] = useState('')
  const [cost, setCost] = useState('')
  const [currency, setCurrency] = useState('')
  const [note, setNote] = useState('')
  const [placeId, setPlaceId] = useState<string | null>(null)
  const [hasStart, setHasStart] = useState(false)
  const [startsAt, setStartsAt] = useState<string | null>(null)
  const [hasEnd, setHasEnd] = useState(false)
  const [endsAt, setEndsAt] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!id) return
    setBookings(await getBookings(id))
    setPlaces(await getPlaces(id))
  }, [id])

  useFocusEffect(
    useCallback(() => {
      load()
      // eslint-disable-next-line react-hooks/exhaustive-deps -- version is a deliberate extra trigger, not a missing read
    }, [load, version])
  )

  const placesById = useMemo(() => new Map(places.map((p) => [p.id, p])), [places])

  // Grouped by kind, each group sorted by starts_at (nulls last) -- see
  // PLAN.md's Decision 7 for why this groups by kind rather than by
  // traveller the way the reference artifact does.
  const grouped = useMemo(() => {
    return BOOKING_KIND_ORDER.map((k) => ({
      kind: k,
      items: bookings
        .filter((b) => b.kind === k)
        .sort((a, b) => {
          if (!a.starts_at && !b.starts_at) return 0
          if (!a.starts_at) return 1
          if (!b.starts_at) return -1
          return a.starts_at.localeCompare(b.starts_at)
        }),
    })).filter((group) => group.items.length > 0)
  }, [bookings])

  async function addBooking() {
    const trimmed = title.trim()
    if (!trimmed || !session?.user || !id) return
    setError(null)
    setAdding(true)
    try {
      const parsedCost = cost.trim() ? Math.round(Number(cost) * 100) : null
      await createBooking({
        tripId: id,
        kind,
        title: trimmed,
        operator: operator.trim(),
        reference: reference.trim(),
        startsAt: hasStart ? startsAt : null,
        endsAt: hasEnd ? endsAt : null,
        fromLabel: fromLabel.trim(),
        toLabel: toLabel.trim(),
        placeId,
        costCents: parsedCost !== null && !Number.isNaN(parsedCost) ? parsedCost : null,
        currency: currency.trim(),
        note: note.trim(),
        createdBy: session.user.id,
      })
      setTitle('')
      setOperator('')
      setReference('')
      setFromLabel('')
      setToLabel('')
      setCost('')
      setCurrency('')
      setNote('')
      setPlaceId(null)
      setHasStart(false)
      setStartsAt(null)
      setHasEnd(false)
      setEndsAt(null)
      await load()
    } catch (e) {
      setError(String(e))
    } finally {
      setAdding(false)
    }
  }

  async function removeBooking(bookingId: string) {
    setError(null)
    try {
      await deleteBooking(bookingId)
      await load()
    } catch (e) {
      setError(String(e))
    }
  }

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
            Bookings
          </Text>
        </View>

        <View style={[styles.panel, { borderColor: colors.line }]}>
          <Text variant='bodyMedium' size='label' style={{ marginBottom: spacing.sm }}>
            Add a booking
          </Text>

          <View style={[styles.chipRow, { marginBottom: spacing.sm }]}>
            {BOOKING_KIND_ORDER.map((k) => {
              const selected = kind === k
              return (
                <Pressable
                  key={k}
                  accessibilityRole='button'
                  accessibilityState={{ selected }}
                  onPress={() => setKind(k)}
                  style={[
                    styles.chip,
                    { borderColor: colors.line, backgroundColor: selected ? colors.red : 'transparent' },
                  ]}
                >
                  <Text size='small' color={selected ? '#fff' : colors.ink}>
                    {BOOKING_KIND_LABELS[k]}
                  </Text>
                </Pressable>
              )
            })}
          </View>

          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder='Title (e.g. "CZ644 Melbourne → Guangzhou")'
            placeholderTextColor={colors.soft}
            style={[styles.input, { borderColor: colors.line, color: colors.ink, marginBottom: spacing.sm }]}
          />
          <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm }}>
            <TextInput
              value={operator}
              onChangeText={setOperator}
              placeholder='Operator'
              placeholderTextColor={colors.soft}
              style={[styles.input, { flex: 1, borderColor: colors.line, color: colors.ink }]}
            />
            <TextInput
              value={reference}
              onChangeText={setReference}
              placeholder='Reference'
              placeholderTextColor={colors.soft}
              style={[styles.input, { flex: 1, borderColor: colors.line, color: colors.ink }]}
            />
          </View>

          <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm }}>
            <View style={{ flex: 1 }}>
              {hasStart ? (
                <>
                  <DateField label='Start date' value={startsAt} onChange={setStartsAt} />
                  <Text
                    size='small'
                    color={colors.soft}
                    onPress={() => {
                      setHasStart(false)
                      setStartsAt(null)
                    }}
                    style={{ marginTop: spacing.xs }}
                  >
                    Remove
                  </Text>
                </>
              ) : (
                <Text size='small' color={colors.soft} onPress={() => setHasStart(true)}>
                  + Start date
                </Text>
              )}
            </View>
            <View style={{ flex: 1 }}>
              {hasEnd ? (
                <>
                  <DateField label='End date' value={endsAt} onChange={setEndsAt} minimumDate={startsAt ?? undefined} />
                  <Text
                    size='small'
                    color={colors.soft}
                    onPress={() => {
                      setHasEnd(false)
                      setEndsAt(null)
                    }}
                    style={{ marginTop: spacing.xs }}
                  >
                    Remove
                  </Text>
                </>
              ) : (
                <Text size='small' color={colors.soft} onPress={() => setHasEnd(true)}>
                  + End date
                </Text>
              )}
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm }}>
            <TextInput
              value={fromLabel}
              onChangeText={setFromLabel}
              placeholder='From'
              placeholderTextColor={colors.soft}
              style={[styles.input, { flex: 1, borderColor: colors.line, color: colors.ink }]}
            />
            <TextInput
              value={toLabel}
              onChangeText={setToLabel}
              placeholder='To'
              placeholderTextColor={colors.soft}
              style={[styles.input, { flex: 1, borderColor: colors.line, color: colors.ink }]}
            />
          </View>

          <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm }}>
            <TextInput
              value={cost}
              onChangeText={setCost}
              placeholder='Cost'
              placeholderTextColor={colors.soft}
              keyboardType='decimal-pad'
              style={[styles.input, { flex: 1, borderColor: colors.line, color: colors.ink }]}
            />
            <TextInput
              value={currency}
              onChangeText={setCurrency}
              placeholder='Currency (e.g. AUD)'
              placeholderTextColor={colors.soft}
              autoCapitalize='characters'
              maxLength={3}
              style={[styles.input, { flex: 1, borderColor: colors.line, color: colors.ink }]}
            />
          </View>

          {places.length > 0 ? (
            <>
              <Text size='small' color={colors.soft} style={{ marginBottom: spacing.xs }}>
                Linked place (optional)
              </Text>
              <View style={[styles.chipRow, { marginBottom: spacing.sm }]}>
                {places.map((place) => {
                  const selected = placeId === place.id
                  return (
                    <Pressable
                      key={place.id}
                      accessibilityRole='button'
                      accessibilityState={{ selected }}
                      onPress={() => setPlaceId(selected ? null : place.id)}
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
            </>
          ) : null}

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

          <Button title='Add booking' onPress={addBooking} loading={adding} disabled={!title.trim()} />

          {error ? (
            <Text color={colors.blocker} size='small' style={{ marginTop: spacing.sm }}>
              {error}
            </Text>
          ) : null}
        </View>

        {grouped.length === 0 ? (
          <Text color={colors.soft} style={{ padding: spacing.lg, textAlign: 'center' }}>
            No bookings yet.
          </Text>
        ) : (
          grouped.map(({ kind: k, items }) => (
            <View key={k} style={styles.kindBlock}>
              <Text size='label' color={colors.soft} style={{ marginBottom: spacing.xs }}>
                {BOOKING_KIND_LABELS[k]}
              </Text>
              <View style={{ gap: spacing.sm }}>
                {items.map((booking) => {
                  const linkedPlace = booking.place_id ? placesById.get(booking.place_id) : null
                  const hasCost = booking.cost_cents !== null && booking.currency
                  return (
                    <View key={booking.id} style={[styles.bookingCard, { borderColor: colors.line }]}>
                      <Text variant='bodyMedium' size='body'>
                        {booking.title}
                      </Text>
                      {booking.operator || booking.reference ? (
                        <Text size='small' color={colors.soft}>
                          {[booking.operator, booking.reference].filter(Boolean).join(' · ')}
                        </Text>
                      ) : null}
                      {booking.starts_at || booking.ends_at ? (
                        <Text size='small' color={colors.soft} style={{ marginTop: spacing.xs }}>
                          {[booking.starts_at, booking.ends_at].filter(Boolean).join(' – ')}
                        </Text>
                      ) : null}
                      {booking.from_label || booking.to_label ? (
                        <Text size='small' color={colors.soft}>
                          {[booking.from_label, booking.to_label].filter(Boolean).join(' → ')}
                        </Text>
                      ) : null}
                      {hasCost ? (
                        <Text size='small' color={colors.soft}>
                          {(booking.cost_cents! / 100).toFixed(2)} {booking.currency}
                        </Text>
                      ) : null}
                      {booking.note ? (
                        <Text size='small' color={colors.soft} style={{ marginTop: spacing.xs }}>
                          {booking.note}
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
                        onPress={() => removeBooking(booking.id)}
                        accessibilityLabel={`Remove ${booking.title}`}
                        style={{ marginTop: spacing.sm, alignSelf: 'flex-start' }}
                      />
                    </View>
                  )
                })}
              </View>
            </View>
          ))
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
  input: {
    minHeight: minTouchTarget,
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
    fontSize: 16,
  },
  noteInput: { minHeight: 80, paddingTop: spacing.sm, textAlignVertical: 'top' },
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
  kindBlock: { marginBottom: spacing.lg },
  bookingCard: { padding: spacing.md, borderWidth: 1, borderRadius: radius.card },
})
