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
}

/** Web has no equivalent to @expo/ui's native picker, so this is a plain HTML date input styled to match the app's text fields. See date-field.tsx for the native implementation behind the same import path. */
export function DateField({ label, value, onChange, minimumDate, error }: Props) {
  const { colors } = useAppTheme()

  return (
    <View>
      <Text variant='bodyMedium' size='label' style={{ marginBottom: spacing.xs }}>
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
          borderColor: colors.line,
          borderRadius: radius.card,
          paddingLeft: spacing.md,
          paddingRight: spacing.md,
          fontSize: 16,
          fontFamily: 'inherit',
          color: colors.ink,
          backgroundColor: 'transparent',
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
