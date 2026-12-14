import { router } from 'expo-router'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'

import { daysUntil, fromDateOnly } from '@/lib/dates'

import { Text } from './text'
import { useAppTheme } from './theme'
import { radius, spacing } from './tokens'

export type DayStripDestination = {
  id: string
  name: string
  accent: string
}

export type DayStripDay = {
  id: string
  date: string
  destination_id: string | null
  short_label: string | null
}

const WEEKDAY_FORMAT = new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'UTC' })

/**
 * The trip hero's at-a-glance day strip: one card per day, date + weekday +
 * whatever short_label the day has been given, with a top border in that
 * day's destination accent (see docs/design-tokens.md's "Timeline columns
 * take a 6px top border"). Today's card gets a gold ring so an in-progress
 * trip is obvious without reading every date. Lives on a dark hero
 * background, so colours here are hand-picked for contrast against that,
 * not the theme's usual light-mode line/soft tokens.
 */
export function DayStrip({
  tripId,
  days,
  destinations,
}: {
  tripId: string
  days: DayStripDay[]
  destinations: DayStripDestination[]
}) {
  const { colors } = useAppTheme()
  if (days.length === 0) return null

  const destinationsById = new Map(destinations.map((d) => [d.id, d]))

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {days.map((day) => {
        const destination = day.destination_id ? destinationsById.get(day.destination_id) : null
        const isToday = daysUntil(day.date) === 0
        const label = destination
          ? `${day.date}, ${destination.name}${day.short_label ? `, ${day.short_label}` : ''}`
          : `${day.date}${day.short_label ? `, ${day.short_label}` : ''}`

        return (
          <Pressable
            key={day.id}
            accessibilityRole='button'
            accessibilityLabel={`Open ${label}`}
            onPress={() => router.push(`/trip/${tripId}/day/${day.id}`)}
            style={[
              styles.card,
              {
                backgroundColor: 'rgba(255,255,255,0.12)',
                borderTopColor: destination?.accent ?? 'rgba(255,255,255,0.3)',
              },
              isToday && { borderWidth: 2, borderColor: colors.booking },
            ]}
          >
            <Text variant='bodySemibold' size='body' color='#fff'>
              {fromDateOnly(day.date).getUTCDate()}
            </Text>
            <Text size='label' color='rgba(255,255,255,0.75)'>
              {WEEKDAY_FORMAT.format(fromDateOnly(day.date))}
            </Text>
            {day.short_label ? (
              <Text size='label' color='#fff' numberOfLines={2} style={styles.shortLabel}>
                {day.short_label}
              </Text>
            ) : null}
          </Pressable>
        )
      })}
    </ScrollView>
  )
}

/** The dot + name legend shown under the day strip, one per destination that's actually on this trip. */
export function DayStripLegend({ destinations }: { destinations: DayStripDestination[] }) {
  if (destinations.length === 0) return null

  return (
    <View style={styles.legendRow}>
      {destinations.map((d) => (
        <View key={d.id} style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: d.accent }]} />
          <Text size='label' color='rgba(255,255,255,0.85)'>
            {d.name}
          </Text>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { gap: spacing.sm },
  card: {
    width: 76,
    padding: spacing.sm,
    borderTopWidth: 6,
    borderRadius: radius.card,
  },
  shortLabel: { marginTop: spacing.xs },
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.sm },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
})
