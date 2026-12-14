import { View } from 'react-native'

import { Text } from './text'
import { useAppTheme } from './theme'
import { radius, spacing } from './tokens'

type Props = {
  label: string
  value: string | null
  onChange: (date: string) => void
  minimumDate?: string
  error?: string | null
  /** For placement on a dark/colored background (the trip hero) -- white text, translucent fill, no hardcoded light-theme colors. */
  inverted?: boolean
}

/** Web has no equivalent to @expo/ui's native picker, so this is a plain HTML date input styled to match the app's text fields. See date-field.tsx for the native implementation behind the same import path. */
export function DateField({ label, value, onChange, minimumDate, error, inverted }: Props) {
  const { colors } = useAppTheme()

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
      <input
        type='date'
        value={value ?? ''}
        min={minimumDate ?? undefined}
        onChange={(e) => {
          if (e.target.value) onChange(e.target.value)
        }}
        style={{
          minHeight: 44,
          width: '100%',
          borderWidth: 1,
          borderStyle: 'solid',
          borderColor: inverted ? 'rgba(255,255,255,0.3)' : colors.line,
          borderRadius: radius.card,
          paddingLeft: spacing.md,
          paddingRight: spacing.md,
          fontSize: 16,
          fontFamily: 'inherit',
          color: inverted ? '#fff' : colors.ink,
          backgroundColor: inverted ? 'rgba(255,255,255,0.12)' : 'transparent',
          colorScheme: inverted ? 'dark' : undefined,
          boxSizing: 'border-box',
        }}
      />
      {error ? (
        <Text color={colors.blocker} size='small' style={{ marginTop: spacing.xs }}>
          {error}
        </Text>
      ) : null}
    </View>
  )
}
