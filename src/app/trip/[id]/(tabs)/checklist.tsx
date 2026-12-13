import { useCallback, useMemo, useState } from 'react'
import { Linking, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useFocusEffect, useGlobalSearchParams } from 'expo-router'

import { createChecklistItem, deleteChecklistItem, toggleChecklistItemDone } from '@/db/mutations/checklist'
import { getChecklistItems, type LocalChecklistItemRow } from '@/db/queries/checklist'
import { getPlaces, type LocalPlaceRow } from '@/db/queries/places'
import { Button } from '@/design/button'
import { DateField } from '@/design/date-field'
import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { minTouchTarget, radius, spacing } from '@/design/tokens'
import { useAuth } from '@/lib/auth-context'
import { useSync, useTripSync } from '@/lib/sync-context'

export default function Checklist() {
  // See places.tsx for why this is useGlobalSearchParams, not
  // useLocalSearchParams, now that every tab is a Tabs leaf.
  const { id } = useGlobalSearchParams<{ id: string }>()
  const { colors } = useAppTheme()
  const { session } = useAuth()
  const { version } = useSync()
  useTripSync(id)

  const [items, setItems] = useState<LocalChecklistItemRow[]>([])
  const [places, setPlaces] = useState<LocalPlaceRow[]>([])

  const [title, setTitle] = useState('')
  const [dueLabel, setDueLabel] = useState('')
  const [note, setNote] = useState('')
  const [externalUrl, setExternalUrl] = useState('')
  const [placeId, setPlaceId] = useState<string | null>(null)
  const [hasDueDate, setHasDueDate] = useState(false)
  const [dueAt, setDueAt] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!id) return
    setItems(await getChecklistItems(id))
    setPlaces(await getPlaces(id))
  }, [id])

  useFocusEffect(
    useCallback(() => {
      load()
      // eslint-disable-next-line react-hooks/exhaustive-deps -- version is a deliberate extra trigger, not a missing read
    }, [load, version])
  )

  const placesById = useMemo(() => new Map(places.map((p) => [p.id, p])), [places])
  const doneCount = items.filter((item) => item.done_at).length

  async function addItem() {
    const trimmed = title.trim()
    if (!trimmed || !session?.user || !id) return
    setError(null)
    setAdding(true)
    try {
      await createChecklistItem({
        tripId: id,
        title: trimmed,
        dueLabel: dueLabel.trim(),
        dueAt: hasDueDate ? dueAt : null,
        note: note.trim(),
        placeId,
        externalUrl: externalUrl.trim(),
        createdBy: session.user.id,
      })
      setTitle('')
      setDueLabel('')
      setNote('')
      setExternalUrl('')
      setPlaceId(null)
      setHasDueDate(false)
      setDueAt(null)
      await load()
    } catch (e) {
      setError(String(e))
    } finally {
      setAdding(false)
    }
  }

  async function toggleItem(itemId: string, done: boolean) {
    setError(null)
    try {
      await toggleChecklistItemDone(itemId, done)
      await load()
    } catch (e) {
      setError(String(e))
    }
  }

  async function removeItem(itemId: string) {
    setError(null)
    try {
      await deleteChecklistItem(itemId)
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
            Checklist
          </Text>
          {items.length > 0 ? (
            <Text size='small' color={colors.soft}>
              {doneCount}/{items.length} done
            </Text>
          ) : null}
        </View>

        <View style={[styles.panel, { borderColor: colors.line }]}>
          <Text variant='bodyMedium' size='label' style={{ marginBottom: spacing.sm }}>
            Add a checklist item
          </Text>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder='Title'
            placeholderTextColor={colors.soft}
            style={[styles.input, { borderColor: colors.line, color: colors.ink, marginBottom: spacing.sm }]}
          />
          <TextInput
            value={dueLabel}
            onChangeText={setDueLabel}
            placeholder='Due label (e.g. "Opens Sat 19 Dec, 11:00 China time")'
            placeholderTextColor={colors.soft}
            style={[styles.input, { borderColor: colors.line, color: colors.ink, marginBottom: spacing.sm }]}
          />

          {hasDueDate ? (
            <View style={{ marginBottom: spacing.sm }}>
              <DateField label='Due date' value={dueAt} onChange={setDueAt} />
              <Text
                size='small'
                color={colors.soft}
                onPress={() => {
                  setHasDueDate(false)
                  setDueAt(null)
                }}
                style={{ marginTop: spacing.xs }}
              >
                Remove date
              </Text>
            </View>
          ) : (
            <Text
              size='small'
              color={colors.soft}
              onPress={() => setHasDueDate(true)}
              style={{ marginBottom: spacing.sm }}
            >
              + Add a due date
            </Text>
          )}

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
          <TextInput
            value={externalUrl}
            onChangeText={setExternalUrl}
            placeholder='External URL (optional)'
            placeholderTextColor={colors.soft}
            autoCapitalize='none'
            style={[styles.input, { borderColor: colors.line, color: colors.ink, marginBottom: spacing.sm }]}
          />

          <Button title='Add item' onPress={addItem} loading={adding} disabled={!title.trim()} />

          {error ? (
            <Text color={colors.blocker} size='small' style={{ marginTop: spacing.sm }}>
              {error}
            </Text>
          ) : null}
        </View>

        {items.length === 0 ? (
          <Text color={colors.soft} style={{ padding: spacing.lg, textAlign: 'center' }}>
            Nothing on the checklist yet.
          </Text>
        ) : (
          <View style={{ gap: spacing.sm }}>
            {items.map((item) => {
              const done = Boolean(item.done_at)
              const linkedPlace = item.place_id ? placesById.get(item.place_id) : null
              return (
                <View key={item.id} style={[styles.itemCard, { borderColor: colors.line }]}>
                  <View style={styles.itemHeader}>
                    <Pressable
                      accessibilityRole='checkbox'
                      accessibilityState={{ checked: done }}
                      onPress={() => toggleItem(item.id, !done)}
                      style={[
                        styles.checkbox,
                        { borderColor: colors.line, backgroundColor: done ? colors.red : 'transparent' },
                      ]}
                    >
                      {done ? <Text color='#fff' size='label'>✓</Text> : null}
                    </Pressable>
                    <View style={{ flex: 1 }}>
                      <Text
                        variant='bodyMedium'
                        size='body'
                        color={done ? colors.soft : colors.ink}
                        style={done ? { textDecorationLine: 'line-through' } : undefined}
                      >
                        {item.title}
                      </Text>
                      {item.due_label ? (
                        <View
                          style={[
                            styles.badge,
                            { backgroundColor: done ? 'transparent' : colors.booking, marginTop: spacing.xs },
                          ]}
                        >
                          <Text size='label' color={done ? colors.soft : colors.bookingInk}>
                            {item.due_label}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </View>

                  {item.note ? (
                    <Text size='small' color={colors.soft} style={{ marginTop: spacing.xs }}>
                      {item.note}
                    </Text>
                  ) : null}
                  {linkedPlace ? (
                    <Text size='small' color={colors.soft} style={{ marginTop: spacing.xs }}>
                      {linkedPlace.name}
                    </Text>
                  ) : null}
                  {item.external_url ? (
                    <Text
                      size='small'
                      color={colors.red}
                      onPress={() => Linking.openURL(item.external_url!)}
                      style={{ marginTop: spacing.xs }}
                    >
                      Open link
                    </Text>
                  ) : null}

                  <Button
                    title='Remove'
                    variant='ghost'
                    onPress={() => removeItem(item.id)}
                    accessibilityLabel={`Remove ${item.title}`}
                    style={{ marginTop: spacing.sm, alignSelf: 'flex-start' }}
                  />
                </View>
              )
            })}
          </View>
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
  itemCard: { padding: spacing.md, borderWidth: 1, borderRadius: radius.card },
  itemHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  checkbox: {
    width: 24,
    height: 24,
    borderWidth: 1,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.hairline,
  },
  badge: { paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.chip, alignSelf: 'flex-start' },
})
