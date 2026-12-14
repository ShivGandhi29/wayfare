import { useCallback, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'

import { CapabilityError } from '@/ai/capability-error'
import { useAiProvider } from '@/ai/registry'
import {
  acceptSuggestion,
  createDayItem,
  createSuggestedDayItem,
  deleteDayItem,
  dismissSuggestion,
} from '@/db/mutations/day-items'
import { updateDayShortLabel } from '@/db/mutations/days'
import { createPlace } from '@/db/mutations/places'
import { type DaySlot, getDayItems, type LocalDayItemRow } from '@/db/queries/day-items'
import { getDays, type LocalDayRow } from '@/db/queries/days'
import { getDestinations, type LocalDestinationRow } from '@/db/queries/destinations'
import { getPlaces, type LocalPlaceRow, type PlaceCategory } from '@/db/queries/places'
import { Button } from '@/design/button'
import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { fonts, minTouchTarget, radius, spacing, type } from '@/design/tokens'
import { useAuth } from '@/lib/auth-context'
import { formatDateLong } from '@/lib/dates'
import { useSync, useTripSync } from '@/lib/sync-context'

// PLAN.md's Day Detail: three slot columns (morning/afternoon/evening),
// then a footer of transport and food -- same order here, just stacked
// vertically rather than in columns, since the whole app is mobile-first.
const PRIMARY_SLOTS: { key: DaySlot; label: string }[] = [
  { key: 'morning', label: 'Morning' },
  { key: 'afternoon', label: 'Afternoon' },
  { key: 'evening', label: 'Evening' },
]
const FOOTER_SLOTS: { key: DaySlot; label: string }[] = [
  { key: 'transport', label: 'Transport' },
  { key: 'food', label: 'Food' },
]

// A reasonable guess at category, not a prompt the user has to answer --
// quick-adding a place from the day view should stay as fast as free text.
// Wrong category is cheap to notice and fix later from the Places tab.
const DEFAULT_CATEGORY: Record<DaySlot, PlaceCategory> = {
  morning: 'sight',
  afternoon: 'sight',
  evening: 'night',
  transport: 'transit',
  food: 'food',
}

type PickablePlace = LocalPlaceRow & { accent: string }

type SlotSectionProps = {
  label: string
  items: LocalDayItemRow[]
  suggestions: LocalDayItemRow[]
  itemLabel: (item: LocalDayItemRow) => string
  availablePlaces: PickablePlace[]
  draft: string
  adding: boolean
  onChangeDraft: (text: string) => void
  onAdd: () => void
  onAddPlace: (placeId: string) => void
  onAddAsPlace: (() => void) | null
  onRemove: (itemId: string) => void
  onAcceptSuggestion: (itemId: string) => void
  onDismissSuggestion: (itemId: string) => void
}

/**
 * One slot's list + place picker + add row. A top-level component, not
 * nested inside DayDetail -- a function defined inside a render body gets a
 * new identity every render, which would remount this (and reset each
 * TextInput) on every single keystroke in any slot.
 */
function SlotSection({
  label,
  items,
  suggestions,
  itemLabel,
  availablePlaces,
  draft,
  adding,
  onChangeDraft,
  onAdd,
  onAddPlace,
  onAddAsPlace,
  onRemove,
  onAcceptSuggestion,
  onDismissSuggestion,
}: SlotSectionProps) {
  const { colors } = useAppTheme()

  return (
    <View style={[styles.panel, { borderColor: colors.line }]}>
      <Text variant='bodyMedium' size='label' style={{ marginBottom: spacing.sm }}>
        {label}
      </Text>

      {items.length > 0 ? (
        <View style={{ gap: spacing.xs, marginBottom: spacing.sm }}>
          {items.map((item) => (
            <View key={item.id} style={[styles.itemRow, { borderColor: colors.line }]}>
              <Text size='body' style={{ flex: 1 }}>
                {itemLabel(item)}
              </Text>
              <Button
                title='Remove'
                variant='ghost'
                onPress={() => onRemove(item.id)}
                accessibilityLabel={`Remove "${itemLabel(item)}" from ${label}`}
              />
            </View>
          ))}
        </View>
      ) : null}

      {suggestions.length > 0 ? (
        <View style={{ gap: spacing.xs, marginBottom: spacing.sm }}>
          {suggestions.map((suggestion) => (
            <View key={suggestion.id} style={[styles.suggestionCard, { borderColor: colors.suggest, backgroundColor: colors.suggestBg }]}>
              <Text size='label' color={colors.suggest}>
                Suggestion
              </Text>
              <Text size='body' style={{ marginTop: spacing.hairline }}>
                {itemLabel(suggestion)}
              </Text>
              {suggestion.rationale ? (
                <Text size='small' color={colors.soft} style={{ marginTop: spacing.hairline }}>
                  {suggestion.rationale}
                </Text>
              ) : null}
              <View style={styles.row}>
                <Button title='Accept' onPress={() => onAcceptSuggestion(suggestion.id)} />
                <Button title='Dismiss' variant='ghost' onPress={() => onDismissSuggestion(suggestion.id)} />
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {availablePlaces.length > 0 ? (
        <View style={[styles.chipRow, { marginBottom: spacing.sm }]}>
          {availablePlaces.map((place) => (
            <Pressable
              key={place.id}
              accessibilityRole='button'
              accessibilityLabel={`Add ${place.name} to ${label.toLowerCase()}`}
              onPress={() => onAddPlace(place.id)}
              style={[styles.chip, { borderColor: place.accent }]}
            >
              <View style={[styles.chipDot, { backgroundColor: place.accent }]} />
              <Text size='small'>{place.name}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      <View style={styles.row}>
        <TextInput
          value={draft}
          onChangeText={onChangeDraft}
          placeholder={`Add to ${label.toLowerCase()}`}
          placeholderTextColor={colors.soft}
          style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
          onSubmitEditing={onAdd}
          returnKeyType='done'
        />
        <Button title='Add' onPress={onAdd} loading={adding} disabled={!draft.trim()} />
      </View>

      {onAddAsPlace && draft.trim() ? (
        <Text
          size='small'
          color={colors.red}
          onPress={onAddAsPlace}
          style={{ marginTop: spacing.xs }}
          accessibilityRole='button'
        >
          + Save &quot;{draft.trim()}&quot; as a new place
        </Text>
      ) : null}
    </View>
  )
}

export default function DayDetail() {
  const { id, dayId } = useLocalSearchParams<{ id: string; dayId: string }>()
  const { colors } = useAppTheme()
  const { session } = useAuth()
  const { version } = useSync()
  useTripSync(id)

  const [day, setDay] = useState<LocalDayRow | null>(null)
  const [destination, setDestination] = useState<LocalDestinationRow | null>(null)
  const [destinations, setDestinations] = useState<LocalDestinationRow[]>([])
  const [places, setPlaces] = useState<LocalPlaceRow[]>([])
  const [items, setItems] = useState<LocalDayItemRow[]>([])
  const [drafts, setDrafts] = useState<Record<DaySlot, string>>({
    morning: '',
    afternoon: '',
    evening: '',
    transport: '',
    food: '',
  })
  const [addingSlot, setAddingSlot] = useState<DaySlot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [drafting, setDrafting] = useState(false)
  const [shortLabelDraft, setShortLabelDraft] = useState<string | null>(null)
  const [shortLabelError, setShortLabelError] = useState<string | null>(null)
  const { provider } = useAiProvider()

  const load = useCallback(async () => {
    if (!id || !dayId) return
    const days = await getDays(id)
    const found = days.find((d) => d.id === dayId) ?? null
    setDay(found)

    const fetchedDestinations = await getDestinations(id)
    setDestinations(fetchedDestinations)
    setDestination(
      found?.destination_id ? (fetchedDestinations.find((d) => d.id === found.destination_id) ?? null) : null
    )

    setPlaces(await getPlaces(id))
    setItems(await getDayItems(dayId))
  }, [id, dayId])

  useFocusEffect(
    useCallback(() => {
      load()
      // eslint-disable-next-line react-hooks/exhaustive-deps -- version is a deliberate extra trigger, not a missing read
    }, [load, version])
  )

  function itemsFor(slot: DaySlot) {
    return items.filter((item) => item.slot === slot && item.kind === 'plan')
  }

  function suggestionsFor(slot: DaySlot) {
    return items.filter((item) => item.slot === slot && item.kind === 'suggestion')
  }

  const placesById = new Map(places.map((p) => [p.id, p]))
  const destinationAccent = new Map(destinations.map((d) => [d.id, d.accent]))

  function itemLabel(item: LocalDayItemRow): string {
    if (item.place_id) {
      return placesById.get(item.place_id)?.name ?? item.text ?? 'Unknown place'
    }
    return item.text ?? ''
  }

  // If the day has an assigned destination, only that destination's places
  // are candidates to pick from; otherwise every trip place is fair game.
  // Places already added to THIS slot are excluded so the chip row doesn't
  // keep offering a place you've already added here.
  function availablePlacesFor(slot: DaySlot): PickablePlace[] {
    const usedPlaceIds = new Set(itemsFor(slot).map((item) => item.place_id).filter((p): p is string => p !== null))
    return places
      .filter((p) => (day?.destination_id ? p.destination_id === day.destination_id : true))
      .filter((p) => !usedPlaceIds.has(p.id))
      .map((p) => ({ ...p, accent: (p.destination_id && destinationAccent.get(p.destination_id)) || colors.soft }))
  }

  async function addItem(slot: DaySlot) {
    const text = drafts[slot].trim()
    if (!text || !session?.user || !id || !dayId) return
    setError(null)
    setAddingSlot(slot)
    try {
      await createDayItem({ tripId: id, dayId, slot, text, createdBy: session.user.id })
      setDrafts((prev) => ({ ...prev, [slot]: '' }))
      await load()
    } catch (e) {
      setError(String(e))
    } finally {
      setAddingSlot(null)
    }
  }

  async function addPlaceItem(slot: DaySlot, placeId: string) {
    if (!session?.user || !id || !dayId) return
    setError(null)
    setAddingSlot(slot)
    try {
      await createDayItem({ tripId: id, dayId, slot, placeId, createdBy: session.user.id })
      await load()
    } catch (e) {
      setError(String(e))
    } finally {
      setAddingSlot(null)
    }
  }

  // Lets a place be created from the day view itself, instead of requiring a
  // trip to the Places tab first -- in practice, most things typed into a day
  // slot are a specific place, not a note. Only offered when the day has an
  // assigned destination: a place needs one, same as the Places tab's own
  // required destination chip.
  async function addDraftAsPlace(slot: DaySlot) {
    const name = drafts[slot].trim()
    if (!name || !session?.user || !id || !dayId || !day?.destination_id) return
    setError(null)
    setAddingSlot(slot)
    try {
      const placeId = await createPlace({
        tripId: id,
        destinationId: day.destination_id,
        name,
        category: DEFAULT_CATEGORY[slot],
        note: '',
        createdBy: session.user.id,
      })
      await createDayItem({ tripId: id, dayId, slot, placeId, createdBy: session.user.id })
      setDrafts((prev) => ({ ...prev, [slot]: '' }))
      await load()
    } catch (e) {
      setError(String(e))
    } finally {
      setAddingSlot(null)
    }
  }

  async function removeItem(itemId: string) {
    setError(null)
    try {
      await deleteDayItem(itemId)
      await load()
    } catch (e) {
      setError(String(e))
    }
  }

  async function handleAcceptSuggestion(itemId: string) {
    if (!session?.user) return
    setError(null)
    try {
      await acceptSuggestion(itemId, session.user.id)
      await load()
    } catch (e) {
      setError(String(e))
    }
  }

  async function handleDismissSuggestion(itemId: string) {
    setError(null)
    try {
      await dismissSuggestion(itemId)
      await load()
    } catch (e) {
      setError(String(e))
    }
  }

  async function saveShortLabel(value: string) {
    if (!day) return
    const trimmed = value.trim()
    if (trimmed === (day.short_label ?? '')) {
      setShortLabelDraft(null)
      return
    }
    setShortLabelError(null)
    try {
      await updateDayShortLabel(day.id, trimmed)
      setShortLabelDraft(null)
      await load()
    } catch (e) {
      setShortLabelError(String(e))
    }
  }

  async function draftThisDay() {
    if (!id || !dayId) return
    setError(null)
    setDrafting(true)
    try {
      const suggestions = await provider.draftDay({ tripId: id, dayId })
      for (const suggestion of suggestions) {
        await createSuggestedDayItem({
          tripId: id,
          dayId,
          slot: suggestion.slot,
          placeId: suggestion.placeId,
          text: suggestion.text,
          rationale: suggestion.rationale,
        })
      }
      await load()
    } catch (e) {
      setError(e instanceof CapabilityError ? e.message : 'Could not draft this day. Try again in a moment.')
    } finally {
      setDrafting(false)
    }
  }

  function slotProps(slot: DaySlot, label: string): SlotSectionProps {
    return {
      label,
      items: itemsFor(slot),
      suggestions: suggestionsFor(slot),
      itemLabel,
      availablePlaces: availablePlacesFor(slot),
      draft: drafts[slot],
      adding: addingSlot === slot,
      onChangeDraft: (text) => setDrafts((prev) => ({ ...prev, [slot]: text })),
      onAdd: () => addItem(slot),
      onAddPlace: (placeId) => addPlaceItem(slot, placeId),
      onAddAsPlace: day?.destination_id ? () => addDraftAsPlace(slot) : null,
      onRemove: removeItem,
      onAcceptSuggestion: handleAcceptSuggestion,
      onDismissSuggestion: handleDismissSuggestion,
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
            ← Trip
          </Text>
        </View>

        <View style={[styles.titleBlock, { borderLeftColor: destination?.accent ?? colors.line }]}>
          <Text variant='display' size='h2'>
            {day ? formatDateLong(day.date) : ' '}
          </Text>
          {destination ? (
            <Text size='small' color={colors.soft}>
              {destination.name}
            </Text>
          ) : null}
          <TextInput
            value={shortLabelDraft ?? day?.short_label ?? ''}
            onChangeText={setShortLabelDraft}
            onBlur={() => saveShortLabel(shortLabelDraft ?? day?.short_label ?? '')}
            placeholder='Short label for the trip hero, e.g. "Arrive"'
            placeholderTextColor={colors.soft}
            style={[styles.shortLabelInput, { color: colors.ink }]}
          />
          {shortLabelError ? (
            <Text color={colors.blocker} size='small'>
              {shortLabelError}
            </Text>
          ) : null}
        </View>

        {provider.available && provider.supports('draftDay') ? (
          <View style={styles.draftRow}>
            <Button title='Draft this day' variant='ghost' onPress={draftThisDay} loading={drafting} />
          </View>
        ) : null}

        {error ? (
          <Text color={colors.blocker} size='small' style={{ marginHorizontal: spacing.lg }}>
            {error}
          </Text>
        ) : null}

        {PRIMARY_SLOTS.map(({ key, label }) => (
          <SlotSection key={key} {...slotProps(key, label)} />
        ))}

        <View style={[styles.sectionDivider, { borderColor: colors.line }]} />

        {FOOTER_SLOTS.map(({ key, label }) => (
          <SlotSection key={key} {...slotProps(key, label)} />
        ))}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: spacing.md, paddingTop: spacing.lg },
  titleBlock: {
    paddingHorizontal: spacing.lg,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    borderLeftWidth: 4,
    paddingLeft: spacing.md,
    gap: spacing.hairline,
  },
  shortLabelInput: {
    fontFamily: fonts.body,
    fontSize: type.small,
    marginTop: spacing.xs,
    padding: 0,
  },
  draftRow: { paddingHorizontal: spacing.lg, marginBottom: spacing.sm, alignItems: 'flex-start' },
  list: { paddingBottom: spacing.xl, gap: spacing.sm },
  panel: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: radius.panel,
  },
  row: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    minHeight: minTouchTarget,
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
    fontSize: 16,
  },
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
  suggestionCard: { padding: spacing.sm, borderWidth: 1, borderRadius: radius.card },
  sectionDivider: {
    marginHorizontal: spacing.lg,
    marginVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
})
