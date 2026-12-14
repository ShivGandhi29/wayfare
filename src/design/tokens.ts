/**
 * Design tokens for Wayfare, lifted from docs/design-tokens.md.
 *
 * Keep this file and that doc in sync. The doc explains the *why* behind each
 * choice (in particular why destination accents avoid teal and yellow); this
 * file is just the values in a shape the app can import.
 */

export const palette = {
  light: {
    bg: '#ffffff',
    panel: '#fbf5f5',
    ink: '#1d1416',
    soft: '#6b5d60',
    line: '#eadfe0',
    red: '#b8141d',
    hero: '#b8141d',
  },
  dark: {
    bg: '#141012',
    panel: '#1d1719',
    ink: '#f2eaea',
    soft: '#b8aaad',
    line: '#33292b',
    red: '#ef5a52',
    hero: '#4d0b10',
  },
} as const

export type ThemeMode = 'light' | 'dark'
export type PaletteKey = keyof typeof palette.light

/**
 * Semantic colours carry meaning across the whole app: suggest = "Claude
 * proposed this, you haven't accepted it", booking = "this needs booking,
 * there's a deadline". Never reuse these hues for anything else, including
 * destination accents (see `destinationAccents` below).
 */
export const semantic = {
  light: {
    suggest: '#0b5d66',
    suggestBg: '#e3f1f2',
    booking: '#ffc93c',
    bookingInk: '#2a1d00',
    warn: '#9a5b00',
    warnBg: '#fff6da',
    blocker: '#b8141d',
    blockerBg: '#fde8e8',
    info: '#3a5a8a',
    infoBg: '#eaf0fb',
  },
  dark: {
    suggest: '#62b9c0',
    suggestBg: '#15292b',
    booking: '#ffc93c',
    bookingInk: '#2a1d00',
    warn: '#d9a441',
    warnBg: '#2b2410',
    blocker: '#ef5a52',
    blockerBg: '#311414',
    info: '#8fb0e0',
    infoBg: '#15202f',
  },
} as const

export type SemanticKey = keyof typeof semantic.light

/**
 * Seed new destinations from this list, in order, letting the user override.
 * None of these are teal — that hue is reserved for `semantic.suggest` so a
 * destination's colour never gets mistaken for "Claude suggested this".
 */
export const destinationAccents = [
  '#c4161f', // crimson
  '#e0761c', // amber
  '#5a4bb5', // indigo
  '#2f7d4a', // forest
  '#8a5a2b', // brown
  '#2f5fa3', // slate blue
] as const

export const fonts = {
  display: 'BarlowCondensed_700Bold',
  displaySemibold: 'BarlowCondensed_600SemiBold',
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodySemibold: 'Inter_600SemiBold',
  local: 'NotoSansSC_500Medium',
} as const

/**
 * Fluid-ish type scale. Native doesn't get real fluid clamp()s, so these are
 * the "wide" end of each range from the doc — components that need the
 * narrow end on small phones should scale down explicitly.
 */
export const type = {
  hero: 56,
  h2: 38,
  h3: 30,
  count: 64,
  body: 16,
  small: 15,
  label: 13,
} as const

export const spacing = {
  hairline: 2,
  xs: 4,
  tight: 6,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const

export const radius = {
  chip: 999,
  card: 10,
  panel: 14,
} as const

export const minTouchTarget = 44

/**
 * Below `sidebar`, trip navigation is the bottom tab bar; at or above it
 * (tablet portrait and up), it switches to a left-hand sidebar instead.
 */
export const breakpoints = {
  sidebar: 768,
} as const
