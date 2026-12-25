export type ThemeMode = 'dark' | 'light' | 'system'
export type ResolvedTheme = 'dark' | 'light'

export const THEME_STORAGE_KEY = 'srw-theme'

export function isThemeMode(value: string | null): value is ThemeMode {
  return value === 'dark' || value === 'light' || value === 'system'
}

export function readStoredTheme(): ThemeMode {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY)
    return isThemeMode(raw) ? raw : 'dark'
  } catch {
    return 'dark'
  }
}

export function getSystemTheme(): ResolvedTheme {
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  return mode === 'system' ? getSystemTheme() : mode
}

export function applyTheme(mode: ThemeMode, resolved: ResolvedTheme): void {
  const root = document.documentElement
  root.dataset.theme = resolved
  root.dataset.themeMode = mode
  root.style.colorScheme = resolved
}

let themeSwitchTimer: number | null = null

export function pulseThemeTransition(): void {
  const root = document.documentElement
  root.classList.add('is-theme-switching')
  if (themeSwitchTimer !== null) {
    window.clearTimeout(themeSwitchTimer)
  }
  themeSwitchTimer = window.setTimeout(() => {
    root.classList.remove('is-theme-switching')
    themeSwitchTimer = null
  }, 260)
}
