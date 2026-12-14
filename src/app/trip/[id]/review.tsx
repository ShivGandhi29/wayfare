import { useCallback, useMemo, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'

import { acceptSuggestion, dismissSuggestion } from '@/db/mutations/day-items'
import { dismissFlag, resolveFlag } from '@/db/mutations/flags'
import { getSuggestedDayItems, type SuggestedDayItem } from '@/db/queries/day-items'
import { getOpenFlags, type LocalFlagRow } from '@/db/queries/flags'
import { getPlaces, type LocalPlaceRow } from '@/db/queries/places'
import { Button } from '@/design/button'
import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { radius, spacing } from '@/design/tokens'
import { useAuth } from '@/lib/auth-context'
import { formatDateLong } from '@/lib/dates'
import { useSync, useTripSync } from '@/lib/sync-context'

const SEVERITY_LABELS: Record<string, string> = { info: 'Heads up', warn: 'Warning', blocker: 'Blocker' }

type SeverityColors = { bg: string; fg: string }

/** warn is the fallback -- matches the column's own schema default for a severity value the badge doesn't recognize. */
function severityColors(colors: ReturnType<typeof useAppTheme>['colors'], severity: string): SeverityColors {
  if (severity === 'blocker') return { bg: colors.blockerBg, fg: colors.blocker }
  if (severity === 'info') return { bg: colors.infoBg, fg: colors.info }
  return { bg: colors.warnBg, fg: colors.warn }
}

export default function Review() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { colors } = useAppTheme()
  const { session } = useAuth()
  const { version } = useSync()
  useTripSync(id)

  const [flags, setFlags] = useState<LocalFlagRow[]>([])
  const [suggestions, setSuggestions] = useState<SuggestedDayItem[]>([])
  const [places, setPlaces] = useState<LocalPlaceRow[]>([])

  const load = useCallback(async () => {
    if (!id) return
    setFlags(await getOpenFlags(id))
    setSuggestions(await getSuggestedDayItems(id))
    setPlaces(await getPlaces(id))
  }, [id])

  useFocusEffect(
    useCallback(() => {
      load()
      // eslint-disable-next-line react-hooks/exhaustive-deps -- version is a deliberate extra trigger, not a missing read
    }, [load, version])
  )

  const placesById = useMemo(() => new Map(places.map((p) => [p.id, p])), [places])

  async function handleResolve(flagId: string) {
    if (!session?.user) return
    await resolveFlag(flagId, session.user.id)
    await load()
  }

  async function handleDismissFlag(flagId: string) {
    await dismissFlag(flagId)
    await load()
  }

  async function handleAccept(suggestionId: string) {
    if (!session?.user) return
    await acceptSuggestion(suggestionId, session.user.id)
    await load()
  }

  async function handleDismissSuggestion(suggestionId: string) {
    await dismissSuggestion(suggestionId)
    await load()
  }

  const isEmpty = flags.length === 0 && suggestions.length === 0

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

        <View style={styles.titleBlock}>
          <Text variant='display' size='h2'>
            Review
          </Text>
        </View>

        {isEmpty ? (
          <Text color={colors.soft} style={{ padding: spacing.lg, textAlign: 'center' }}>
            Nothing needs your review right now.
          </Text>
        ) : (
          <View style={{ gap: spacing.sm }}>
            {flags.map((flag) => {
              const severity = severityColors(colors, flag.severity)
              return (
                <View key={flag.id} style={[styles.card, { borderColor: colors.line }]}>
                  <View style={[styles.badge, { backgroundColor: severity.bg }]}>
                    <Text size='label' color={severity.fg}>
                      {SEVERITY_LABELS[flag.severity] ?? flag.severity}
                    </Text>
                  </View>
                  <Text variant='bodyMedium' size='body' style={{ marginTop: spacing.xs }}>
                    {flag.title}
                  </Text>
                  <Text size='small' color={colors.soft} style={{ marginTop: spacing.xs }}>
                    {flag.body}
                  </Text>
                  <View style={styles.cardActions}>
                    <Button title='Resolve' variant='ghost' onPress={() => handleResolve(flag.id)} />
                    <Button title='Dismiss' variant='ghost' onPress={() => handleDismissFlag(flag.id)} />
                  </View>
                </View>
              )
            })}

            {suggestions.map((suggestion) => {
              const place = suggestion.place_id ? placesById.get(suggestion.place_id) : null
              return (
                <View key={suggestion.id} style={[styles.card, { borderColor: colors.line }]}>
                  <View style={[styles.badge, { backgroundColor: colors.suggestBg }]}>
                    <Text size='label' color={colors.suggest}>
                      Suggestion
                    </Text>
                  </View>
                  <Text variant='bodyMedium' size='body' style={{ marginTop: spacing.xs }}>
                    {formatDateLong(suggestion.date)} · {suggestion.slot}: {place ? place.name : suggestion.text}
                  </Text>
                  {suggestion.rationale ? (
                    <Text size='small' color={colors.soft} style={{ marginTop: spacing.xs }}>
                      {suggestion.rationale}
                    </Text>
                  ) : null}
                  <View style={styles.cardActions}>
                    <Button title='Accept' onPress={() => handleAccept(suggestion.id)} />
                    <Button title='Dismiss' variant='ghost' onPress={() => handleDismissSuggestion(suggestion.id)} />
                  </View>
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
  titleBlock: { paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  card: { padding: spacing.md, borderWidth: 1, borderRadius: radius.card },
  badge: { paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.chip, alignSelf: 'flex-start' },
  cardActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
})
