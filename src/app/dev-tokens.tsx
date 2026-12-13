import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { Text } from '@/design/text'
import { useAppTheme } from '@/design/theme'
import { destinationAccents, fonts, palette, radius, semantic, spacing } from '@/design/tokens'

type Swatch = { label: string; hex: string }

function SwatchRow({ swatches }: { swatches: Swatch[] }) {
  const { colors } = useAppTheme()
  return (
    <View style={styles.swatchRow}>
      {swatches.map((s) => (
        <View key={s.label} style={styles.swatchItem}>
          <View style={[styles.swatch, { backgroundColor: s.hex, borderColor: colors.line }]} />
          <Text variant='bodyMedium' size='label'>
            {s.label}
          </Text>
          <Text size='label' color={colors.soft}>
            {s.hex}
          </Text>
        </View>
      ))}
    </View>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const { colors } = useAppTheme()
  return (
    <View style={styles.section}>
      <Text variant='bodySemibold' size='label' color={colors.soft}>
        {title}
      </Text>
      <View style={{ marginTop: spacing.sm }}>{children}</View>
    </View>
  )
}

export default function TokensGallery() {
  const { colors, mode, override, setOverride } = useAppTheme()

  const neutrals: Swatch[] = [
    { label: 'bg', hex: palette[mode].bg },
    { label: 'panel', hex: palette[mode].panel },
    { label: 'ink', hex: palette[mode].ink },
    { label: 'soft', hex: palette[mode].soft },
    { label: 'line', hex: palette[mode].line },
    { label: 'red', hex: palette[mode].red },
  ]

  const semantics: Swatch[] = [
    { label: 'suggest', hex: semantic[mode].suggest },
    { label: 'booking', hex: semantic[mode].booking },
    { label: 'warn', hex: semantic[mode].warn },
    { label: 'blocker', hex: semantic[mode].blocker },
    { label: 'info', hex: semantic[mode].info },
  ]

  const destinations: Swatch[] = destinationAccents.map((hex, i) => ({ label: `dest ${i + 1}`, hex }))

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text variant='display' size='hero'>
          Wayfare
        </Text>
        <Text color={colors.soft} style={{ marginTop: spacing.xs }}>
          Design tokens, rendering for real. Phase 0 scaffold — Expo + TypeScript strict, fonts, theme.
        </Text>

        <View style={[styles.themeRow, { borderColor: colors.line }]}>
          {(['system', 'light', 'dark'] as const).map((opt) => {
            const active = override === opt
            return (
              <Text
                key={opt}
                onPress={() => setOverride(opt)}
                variant='bodySemibold'
                size='label'
                color={active ? colors.bg : colors.ink}
                style={[
                  styles.themePill,
                  { backgroundColor: active ? colors.ink : 'transparent', borderColor: colors.line },
                ]}
              >
                {opt}
              </Text>
            )
          })}
        </View>

        <Section title='Type scale — Barlow Condensed'>
          <Text variant='display' size='hero'>
            Hero 56
          </Text>
          <Text variant='display' size='h2'>
            Heading 38
          </Text>
          <Text variant='displaySemibold' size='h3'>
            Subheading 30
          </Text>
          <Text variant='display' size='count' color={colors.red}>
            106
          </Text>
        </Section>

        <Section title='Type scale — Inter'>
          <Text size='body'>Body 16 — the itinerary text sits here.</Text>
          <Text size='small' color={colors.soft}>
            Small 15 — secondary notes and captions.
          </Text>
          <Text variant='bodyMedium' size='label' color={colors.soft}>
            Label 13 — section labels, sentence case, never all caps.
          </Text>
        </Section>

        <Section title='Local-language names — Noto Sans SC'>
          <Text variant='local' size='body'>
            伏見稲荷大社 · 錦市場 · 道頓堀
          </Text>
        </Section>

        <Section title='Neutrals'>
          <SwatchRow swatches={neutrals} />
        </Section>

        <Section title='Semantic — suggest / booking / warn / blocker / info'>
          <SwatchRow swatches={semantics} />
          <Text size='small' color={colors.soft} style={{ marginTop: spacing.sm }}>
            These mean the same thing everywhere in the app. Suggest is teal on purpose — no destination accent may use
            that hue.
          </Text>
        </Section>

        <Section title='Destination accents'>
          <SwatchRow swatches={destinations} />
        </Section>

        <Section title='Spacing scale'>
          <View style={styles.spacingRow}>
            {Object.entries(spacing).map(([key, value]) => (
              <View key={key} style={styles.spacingItem}>
                <View style={[styles.spacingBar, { width: value, backgroundColor: colors.red }]} />
                <Text size='label' color={colors.soft}>
                  {key} {value}
                </Text>
              </View>
            ))}
          </View>
        </Section>

        <Section title='Radius'>
          <View style={styles.spacingRow}>
            {Object.entries(radius).map(([key, value]) => (
              <View
                key={key}
                style={[
                  styles.radiusBox,
                  { borderRadius: value, borderColor: colors.line, backgroundColor: colors.panel },
                ]}
              >
                <Text size='label' color={colors.soft}>
                  {key}
                </Text>
              </View>
            ))}
          </View>
        </Section>

        <Text size='label' color={colors.soft} style={{ marginTop: spacing.xl, marginBottom: spacing.xxl }}>
          Fonts loaded: {Object.keys(fonts).length}. Mode: {mode} ({override}).
        </Text>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.lg, maxWidth: 720, width: '100%', alignSelf: 'center' },
  section: { marginTop: spacing.xl },
  swatchRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  swatchItem: { width: 84, gap: spacing.hairline },
  swatch: { width: 56, height: 56, borderRadius: radius.card, borderWidth: 1 },
  themeRow: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.lg, alignSelf: 'flex-start' },
  themePill: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.chip,
    borderWidth: 1,
    overflow: 'hidden',
    minHeight: 36,
    textAlign: 'center',
    textAlignVertical: 'center',
  },
  spacingRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg, alignItems: 'flex-end' },
  spacingItem: { alignItems: 'center', gap: spacing.xs },
  spacingBar: { height: 12, borderRadius: 3 },
  radiusBox: { width: 72, height: 56, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
})
