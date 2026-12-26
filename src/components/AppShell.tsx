import { Menu } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { useCoverPalette } from '../hooks/useCoverPalette.ts'
import { usePlayer } from '../hooks/usePlayer.ts'
import { LiveGradient } from './LiveGradient.tsx'
import { PlayerBar } from './PlayerBar.tsx'
import { Sidebar } from './Sidebar.tsx'
import { UploadPopup } from './UploadPopup.tsx'

const COLLAPSE_STORAGE_KEY = 'srw-sidebar-collapsed'

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSE_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

export function AppShell() {
  const [collapsed, setCollapsed] = useState<boolean>(() => readCollapsed())
  const [mobileOpen, setMobileOpen] = useState(false)
  const menuBtnRef = useRef<HTMLButtonElement | null>(null)
  const location = useLocation()
  const { currentSong } = usePlayer()
  const ambientGlow = useCoverPalette(currentSong)

  const handleToggleCollapse = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem(COLLAPSE_STORAGE_KEY, String(next))
      } catch {
        // Ignore storage errors.
      }
      return next
    })
  }, [])

  const handleCloseMobile = useCallback(() => {
    setMobileOpen(false)
    menuBtnRef.current?.focus()
  }, [])

  useEffect(() => {
    const media = window.matchMedia('(min-width: 48.0625rem)')
    const onChange = () => {
      if (media.matches) {
        setMobileOpen(false)
      }
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    const mainEl = document.getElementById('main-content')
    if (mainEl) {
      mainEl.scrollTop = 0
    }
  }, [location.pathname])

  return (
    <div className={collapsed ? 'app-shell is-sidebar-collapsed' : 'app-shell'}>
      <LiveGradient glow={ambientGlow} variant="app" />
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>

      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={handleToggleCollapse}
        mobileOpen={mobileOpen}
        onCloseMobile={handleCloseMobile}
      />

      <div className="app-shell__content">
        <header className="mobile-topbar">
          <button
            ref={menuBtnRef}
            type="button"
            className="icon-btn"
            onClick={() => setMobileOpen(true)}
            aria-expanded={mobileOpen}
            aria-label="Open navigation menu"
          >
            <Menu size={20} aria-hidden="true" />
          </button>
          <Link to="/" className="mobile-topbar__brand">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.75" />
              <circle cx="12" cy="12" r="2.75" fill="currentColor" />
            </svg>
            <span>SongReviewWeb</span>
          </Link>
          <span className="mobile-topbar__spacer" aria-hidden="true" />
        </header>

        <main id="main-content" className="app-main" tabIndex={-1}>
          <div className="app-main__inner">
            <div key={location.pathname} className="route-view">
              <Outlet />
            </div>
          </div>
        </main>
      </div>

      <UploadPopup />
      <PlayerBar />
    </div>
  )
}
