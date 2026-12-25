import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ThemeContext } from './themeContext.ts'
import {
  THEME_STORAGE_KEY,
  applyTheme,
  getSystemTheme,
  pulseThemeTransition,
  readStoredTheme,
  type ResolvedTheme,
  type ThemeMode,
} from './themeUtils.ts'

const CYCLE_ORDER: readonly ThemeMode[] = ['dark', 'light', 'system']

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() => readStoredTheme())
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(() => getSystemTheme())

  const resolvedTheme: ResolvedTheme = theme === 'system' ? systemTheme : theme

  useEffect(() => {
    applyTheme(theme, resolvedTheme)
  }, [theme, resolvedTheme])

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: light)')
    const handleChange = () => {
      setSystemTheme(getSystemTheme())
    }
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [])

  const setTheme = useCallback((next: ThemeMode) => {
    pulseThemeTransition()
    setThemeState(next)
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next)
    } catch {
      // Ignore storage errors (private mode, quota, blocked cookies).
    }
  }, [])

  const cycleTheme = useCallback(() => {
    pulseThemeTransition()
    setThemeState((current) => {
      const idx = CYCLE_ORDER.indexOf(current)
      const next = CYCLE_ORDER[(idx + 1) % CYCLE_ORDER.length]
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next)
      } catch {
        // Ignore storage errors.
      }
      return next
    })
  }, [])

  const value = useMemo(
    () => ({ theme, resolvedTheme, setTheme, cycleTheme }),
    [theme, resolvedTheme, setTheme, cycleTheme],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
