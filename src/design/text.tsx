import { Text as RNText, type TextProps } from 'react-native'

import { useAppTheme } from './theme'
import { fonts, type } from './tokens'

type Variant = keyof typeof fonts
type Size = keyof typeof type

type Props = TextProps & {
  variant?: Variant
  size?: Size
  color?: string
}

/**
 * The one text primitive the app should use. It wires up the right font file
 * for each variant and defaults to the theme's ink colour, so screens never
 * hardcode a font family or a text colour directly.
 */
export function Text({ variant = 'body', size, color, style, ...rest }: Props) {
  const { colors } = useAppTheme()
  const sizeKey: Size = size ?? (variant.startsWith('display') ? 'h2' : 'body')

  return (
    <RNText
      style={[{ fontFamily: fonts[variant], fontSize: type[sizeKey], color: color ?? colors.ink }, style]}
      {...rest}
    />
  )
}
