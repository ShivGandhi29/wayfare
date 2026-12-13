import { useCallback, useState } from 'react'
import { ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'

import { createDayItem, deleteDayItem } from '@/db/mutations/day-items'
import { type DaySlot, getDayItems, type LocalDayItemRow } from '@/db/queries/day-items'
import { getDays, type LocalDayRow } from '@/db/queries/days'
import { getDestinations, type LocalDestinationRow } from '@/db/queries/destinations'
import { Button } from '@/design/button'
import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { minTouchTarget, radius, spacing } from '@/design/tokens'
import { useAuth } from '@/lib/auth-context'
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

type SlotSectionProps = {
  label: string
  items: LocalDayItemRow[]
  draft: string
  adding: boolean
  onChangeDraft: (text: string) => void
  onAdd: () => void
  onRemove: (itemId: string) => void
}

/**
 * One slot's list + add row. A top-level component, not nested inside
 * DayDetail -- a function defined inside a render body gets a new identity
 * every render, which would remount this (and reset each TextInput) on
 * every single keystroke in any slot.
 */
function SlotSection({ label, items, draft, adding, onChangeDraft, onAdd, onRemove }: SlotSectionProps) {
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
                {item.text}
              </Text>
              <Button
                title='Remove'
                variant='ghost'
                onPress={() => onRemove(item.id)}
                accessibilityLabel={`Remove "${item.text}" from ${label}`}
              />
            </View>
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

  const load = useCallback(async () => {
    if (!id || !dayId) return
    const days = await getDays(id)
    const found = days.find((d) => d.id === dayId) ?? null
    setDay(found)

    const destinations = await getDestinations(id)
    setDestination(found?.destination_id ? (destinations.find((d) => d.id === found.destination_id) ?? null) : null)

    setItems(await getDayItems(dayId))
  }, [id, dayId])

  useFocusEffect(
    useCallback(() => {
      load()
      // eslint-disable-next-line react-hooks/exhaustive-deps -- version is a deliberate extra trigger, not a missing read
    }, [load, version])
  )

  function itemsFor(slot: DaySlot) {
    return items.filter((item) => item.slot === slot)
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

  async function removeItem(itemId: string) {
    setError(null)
    try {
      await deleteDayItem(itemId)
      await load()
    } catch (e) {
      setError(String(e))
    }
  }

  function slotProps(slot: DaySlot, label: string): SlotSectionProps {
    return {
      label,
      items: itemsFor(slot),
      draft: drafts[slot],
      adding: addingSlot === slot,
      onChangeDraft: (text) => setDrafts((prev) => ({ ...prev, [slot]: text })),
      onAdd: () => addItem(slot),
      onRemove: removeItem,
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
            {day?.date ?? ' '}
          </Text>
          {destination ? (
            <Text size='small' color={colors.soft}>
              {destination.name}
            </Text>
          ) : null}
        </View>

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
    gap: 2,
  },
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
  sectionDivider: {
    marginHorizontal: spacing.lg,
    marginVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
})
