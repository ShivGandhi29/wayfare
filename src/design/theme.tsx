import AsyncStorage from '@react-native-async-storage/async-storage'
import { createContext, type PropsWithChildren, useContext, useEffect, useMemo, useState } from 'react'

import { useColorScheme } from '@/hooks/use-color-scheme'

import { palette, semantic, type PaletteKey, type SemanticKey, type ThemeMode } from './tokens'

const STORAGE_KEY = 'wayfare.themeOverride'

type ThemeOverride = ThemeMode | 'system'

type ThemeContextValue = {
  /** The resolved mode actually in effect right now. */
  mode: ThemeMode
  /** What the user picked: 'system' follows the OS. */
  override: ThemeOverride
  setOverride: (next: ThemeOverride) => void
  colors: Record<PaletteKey | SemanticKey, string>
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

export function ThemeProvider({ children }: PropsWithChildren) {
  const systemScheme = useColorScheme()
  const [override, setOverrideState] = useState<ThemeOverride>('system')

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then((saved) => {
      if (saved === 'light' || saved === 'dark' || saved === 'system') {
        setOverrideState(saved)
      }
    })
  }, [])

  const setOverride = (next: ThemeOverride) => {
    setOverrideState(next)
    AsyncStorage.setItem(STORAGE_KEY, next).catch(() => {})
  }

  const mode: ThemeMode = override === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : override

  const colors = useMemo(() => ({ ...palette[mode], ...semantic[mode] }), [mode])

  const value = useMemo(() => ({ mode, override, setOverride, colors }), [mode, override, colors])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useAppTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) {
    throw new Error('useAppTheme must be used within a ThemeProvider')
  }
  return ctx
}
