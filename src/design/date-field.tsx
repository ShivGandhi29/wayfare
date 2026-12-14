// eslint-disable-next-line import/no-named-as-default -- this is the package's own documented import style
import DateTimePicker from '@expo/ui/community/datetime-picker'
import { useState } from 'react'
import { Platform, Pressable, StyleSheet, View } from 'react-native'

import { fromDateOnly, toDateOnly } from '@/lib/dates'

import { Text } from './text'
import { useAppTheme } from './theme'
import { radius, spacing } from './tokens'

type Props = {
  label: string
  value: string | null
  onChange: (date: string) => void
  minimumDate?: string
  error?: string | null
  /** For placement on a dark/colored background (the trip hero) -- white text, translucent fill, no hardcoded light-theme colors. Only affects the label and Android's own trigger button; iOS's compact picker is a system control Expo doesn't expose a tint for. */
  inverted?: boolean
}

/**
 * Native (iOS/Android) date-only field, backed by @expo/ui's own SwiftUI/
 * Jetpack Compose picker rather than a custom-built one -- system look,
 * system interaction, nothing to maintain here beyond wiring it up. Web
 * has no equivalent native control, so date-field.web.tsx is a separate
 * implementation behind the same import path; Metro picks whichever one
 * matches the build target automatically.
 *
 * iOS and Android need genuinely different wiring here, not just a
 * different `display` value -- @expo/ui's own docs say so. iOS's
 * 'compact' display is a self-contained inline control that manages its
 * own popover; nothing else needs to be stateful. Android has no such
 * mode (that display value is iOS-only) and its dialog instead opens as
 * soon as the component mounts, with the caller expected to unmount it in
 * response to onValueChange/onDismiss -- the component's mounted lifetime
 * *is* the dialog's lifetime. Always rendering it unconditionally, as this
 * used to, left Android with no unmount signal to close on, which is why
 * the popup never closed.
 */
export function DateField({ label, value, onChange, minimumDate, error, inverted }: Props) {
  const { colors } = useAppTheme()
  const [showPicker, setShowPicker] = useState(false)
  const dateValue = value ? fromDateOnly(value) : new Date()

  return (
    <View>
      <Text
        variant='bodyMedium'
        size='label'
        color={inverted ? 'rgba(255,255,255,0.85)' : undefined}
        style={{ marginBottom: spacing.xs }}
      >
        {label}
      </Text>
      {Platform.OS === 'android' ? (
        <>
          <Pressable
            onPress={() => setShowPicker(true)}
            style={[
              styles.trigger,
              {
                borderColor: inverted ? 'rgba(255,255,255,0.3)' : colors.line,
                backgroundColor: inverted ? 'rgba(255,255,255,0.12)' : 'transparent',
              },
            ]}
          >
            <Text color={inverted ? '#fff' : colors.ink}>{dateValue.toLocaleDateString()}</Text>
          </Pressable>
          {showPicker ? (
            <DateTimePicker
              value={dateValue}
              mode='date'
              presentation='dialog'
              minimumDate={minimumDate ? fromDateOnly(minimumDate) : undefined}
              onValueChange={(_event, selectedDate) => {
                setShowPicker(false)
                if (selectedDate) onChange(toDateOnly(selectedDate))
              }}
              onDismiss={() => setShowPicker(false)}
            />
          ) : null}
        </>
      ) : (
        <DateTimePicker
          value={dateValue}
          mode='date'
          display='compact'
          minimumDate={minimumDate ? fromDateOnly(minimumDate) : undefined}
          onValueChange={(_event, selectedDate) => {
            if (selectedDate) onChange(toDateOnly(selectedDate))
          }}
        />
      )}
      {error ? (
        <Text color={colors.blocker} size='small' style={{ marginTop: spacing.xs }}>
          {error}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  trigger: {
    minHeight: 44,
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
  },
})
