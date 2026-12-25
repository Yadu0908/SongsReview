import { Monitor, Moon, Sun } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'
import type { ThemeMode } from '../context/themeUtils.ts'
import { useTheme } from '../hooks/useTheme.ts'

const OPTIONS: ReadonlyArray<{ mode: ThemeMode; label: string; icon: ReactNode }> = [
  { mode: 'dark', label: 'Dark', icon: <Moon size={13} aria-hidden="true" /> },
  { mode: 'light', label: 'Light', icon: <Sun size={13} aria-hidden="true" /> },
  { mode: 'system', label: 'System', icon: <Monitor size={13} aria-hidden="true" /> },
]

export function ThemeSwitcher({ compact = false }: { compact?: boolean }) {
  const { theme, setTheme, cycleTheme } = useTheme()

  if (compact) {
    const active = OPTIONS.find((item) => item.mode === theme) ?? OPTIONS[0]
    return (
      <button
        type="button"
        className="icon-btn icon-btn--outlined theme-cycle"
        onClick={cycleTheme}
        aria-label={`Theme: ${active.label}. Click to switch theme`}
        title={`Theme: ${active.label}`}
      >
        {active.icon}
      </button>
    )
  }

  const activeIndex = Math.max(
    0,
    OPTIONS.findIndex((item) => item.mode === theme),
  )
  const trackStyle = { '--theme-index': String(activeIndex) } as CSSProperties

  return (
    <div
      className="theme-switcher"
      role="radiogroup"
      aria-label="Color theme"
      style={trackStyle}
    >
      <span className="theme-switcher__thumb" aria-hidden="true" />
      {OPTIONS.map((option) => {
        const isActive = theme === option.mode
        return (
          <button
            key={option.mode}
            type="button"
            role="radio"
            aria-checked={isActive}
            className={isActive ? 'theme-switcher__btn is-active' : 'theme-switcher__btn'}
            onClick={() => setTheme(option.mode)}
            title={`${option.label} theme`}
          >
            {option.icon}
            <span className="theme-switcher__label">{option.label}</span>
          </button>
        )
      })}
    </div>
  )
}
