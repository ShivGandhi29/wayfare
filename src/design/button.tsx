import { Pressable, type PressableProps, type StyleProp, StyleSheet, type ViewStyle } from 'react-native'

import { Text } from './text'
import { useAppTheme } from './theme'
import { minTouchTarget, radius, spacing } from './tokens'

type Props = Omit<PressableProps, 'style' | 'children'> & {
  title: string
  variant?: 'primary' | 'ghost'
  loading?: boolean
  style?: StyleProp<ViewStyle>
}

/** The one button primitive the app should use, so every tappable control shares the same size, radius and feedback. */
export function Button({ title, variant = 'primary', loading, disabled, style, ...rest }: Props) {
  const { colors } = useAppTheme()
  const isPrimary = variant === 'primary'
  const isDisabled = disabled || loading

  return (
    <Pressable
      accessibilityRole='button'
      accessibilityState={{ disabled: isDisabled }}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.base,
        {
          backgroundColor: isPrimary ? colors.red : 'transparent',
          borderWidth: isPrimary ? 0 : 1,
          borderColor: colors.line,
          opacity: isDisabled ? 0.5 : pressed ? 0.85 : 1,
        },
        style,
      ]}
      {...rest}
    >
      <Text variant='bodySemibold' color={isPrimary ? '#fff' : colors.ink}>
        {loading ? 'Please wait…' : title}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  base: {
    minHeight: minTouchTarget,
    borderRadius: radius.chip,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
