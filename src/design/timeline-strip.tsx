import { StyleSheet, View } from 'react-native'

import { Text } from './text'
import { useAppTheme } from './theme'
import { radius, spacing } from './tokens'

export type TimelineStripDestination = {
  id: string
  name: string
  accent: string
}

export type TimelineStripDay = {
  destination_id: string | null
}

type Segment = {
  key: string
  destinationId: string | null
  count: number
}

/** Collapses consecutive days with the same destination_id into one run. */
function buildSegments(days: TimelineStripDay[]): Segment[] {
  const segments: Segment[] = []
  for (const day of days) {
    const last = segments[segments.length - 1]
    if (last && last.destinationId === day.destination_id) {
      last.count += 1
    } else {
      segments.push({ key: `${segments.length}`, destinationId: day.destination_id, count: 1 })
    }
  }
  return segments
}

/**
 * A trip-at-a-glance strip: one colored segment per contiguous run of days
 * assigned to the same destination, width-proportional to how many days
 * that run spans. Uses the same accent each destination already shows on
 * its day cards and map pins (see docs/design-tokens.md) -- a third place
 * for the same color, not a new palette. `days` must already be in date
 * order (src/db/queries/days.ts's getDays sorts ascending).
 */
export function TimelineStrip({
  days,
  destinations,
}: {
  days: TimelineStripDay[]
  destinations: TimelineStripDestination[]
}) {
  const { colors } = useAppTheme()
  if (days.length === 0) return null

  const segments = buildSegments(days)
  const destinationsById = new Map(destinations.map((d) => [d.id, d]))

  // `accessible` collapses this whole subtree into one accessible element,
  // so a screen reader announces this single summary rather than walking
  // into each segment's own label underneath it one at a time.
  const summary = segments
    .map((s) => {
      const label = (s.destinationId ? destinationsById.get(s.destinationId)?.name : null) ?? 'Unassigned'
      return `${label}: ${s.count} day${s.count === 1 ? '' : 's'}`
    })
    .join(', ')

  return (
    <View accessible accessibilityLabel={summary} style={styles.row}>
      {segments.map((segment) => {
        const destination = segment.destinationId ? destinationsById.get(segment.destinationId) : null
        const accent = destination?.accent ?? colors.line
        return (
          <View key={segment.key} style={[styles.segment, { flex: segment.count }]}>
            <View style={[styles.bar, { backgroundColor: accent }]} />
            <Text size='label' color={colors.soft} numberOfLines={1} style={styles.label}>
              {destination?.name ?? '—'}
            </Text>
          </View>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 4, flex: 1 },
  segment: { gap: spacing.xs, minWidth: 0 },
  bar: { height: 8, borderRadius: radius.chip },
  label: { textAlign: 'center' },
})
