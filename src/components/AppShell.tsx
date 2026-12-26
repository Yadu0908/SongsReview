import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigationType } from 'react-router-dom'
import { useCoverPalette } from '../hooks/useCoverPalette.ts'
import { usePlayer } from '../hooks/usePlayer.ts'
import { EASE_OUT_FAST, SPRING_SNAPPY } from '../utils/motionPresets.ts'
import { LiveGradient } from './LiveGradient.tsx'
import { MenuMorphIcon } from './MenuMorphIcon.tsx'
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
  const [isHeroVisible, setIsHeroVisible] = useState(true)
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 48.0625rem)').matches : true,
  )
  const menuBtnRef = useRef<HTMLButtonElement | null>(null)
  const scrollPositionsRef = useRef<Map<string, number>>(new Map())
  const activeKeyRef = useRef<string>('')
  const location = useLocation()
  const navigationType = useNavigationType()
  const isPosterRoute = location.pathname === '/about'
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
      setIsDesktop(media.matches)
      if (media.matches) {
        setMobileOpen(false)
      }
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  // Disable browser auto scroll-restoration while AnimatePresence mode="wait" exits old views.
  useEffect(() => {
    if (!('scrollRestoration' in window.history)) {
      return
    }
    const previous = window.history.scrollRestoration
    window.history.scrollRestoration = 'manual'
    return () => {
      window.history.scrollRestoration = previous
    }
  }, [])

  // Continuously record window scroll position per history entry key without re-rendering.
  useEffect(() => {
    activeKeyRef.current = location.key
    const onScroll = () => {
      scrollPositionsRef.current.set(activeKeyRef.current, window.scrollY)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [location.key])

  const handleRouteExitComplete = useCallback(() => {
    if (navigationType === 'POP') {
      const saved = scrollPositionsRef.current.get(location.key) ?? 0
      window.requestAnimationFrame(() => {
        window.scrollTo({ top: saved, behavior: 'instant' })
      })
      return
    }
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [location.key, navigationType])

  useEffect(() => {
    if (!isPosterRoute) {
      return
    }

    let intersection: IntersectionObserver | null = null
    let mutation: MutationObserver | null = null

    const attach = (target: Element) => {
      intersection?.disconnect()
      intersection = new IntersectionObserver(
        (entries) => {
          const entry = entries[0]
          if (entry) {
            setIsHeroVisible(entry.isIntersecting)
          }
        },
        { threshold: 0.05 },
      )
      intersection.observe(target)
    }

    const existing = document.getElementById('about-hero')
    if (existing) {
      attach(existing)
    } else {
      const container = document.getElementById('main-content')
      if (container) {
        mutation = new MutationObserver(() => {
          const hero = document.getElementById('about-hero')
          if (hero) {
            attach(hero)
            mutation?.disconnect()
            mutation = null
          }
        })
        mutation.observe(container, { childList: true, subtree: true })
      }
    }

    return () => {
      intersection?.disconnect()
      mutation?.disconnect()
    }
  }, [isPosterRoute])

  return (
    <div
      className={[
        'app-shell',
        collapsed ? 'is-sidebar-collapsed' : '',
        isPosterRoute ? 'is-poster' : '',
        isPosterRoute && isHeroVisible ? 'is-hero-visible' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <LiveGradient glow={ambientGlow} />
      <div className="app-grain" aria-hidden="true" />
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>

      <Sidebar
        collapsed={collapsed}
        isDesktop={isDesktop}
        onToggleCollapse={handleToggleCollapse}
        mobileOpen={mobileOpen}
        onCloseMobile={handleCloseMobile}
      />

      <div className="app-shell__content">
        <header className="mobile-topbar">
          <m.button
            ref={menuBtnRef}
            type="button"
            className="icon-btn"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            whileTap={{ scale: 0.9 }}
            transition={SPRING_SNAPPY}
          >
            <MenuMorphIcon open={mobileOpen} />
          </m.button>
          <Link to="/" className="mobile-topbar__brand">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.75" />
              <circle cx="12" cy="12" r="2.75" fill="currentColor" />
            </svg>
            <span>SongReviewWeb</span>
          </Link>
          <span className="mobile-topbar__spacer" aria-hidden="true" />
        </header>

        <main
          id="main-content"
          className={isPosterRoute ? 'app-main is-poster' : 'app-main'}
          tabIndex={-1}
        >
          <div className="app-main__inner">
            <AnimatePresence mode="wait" initial={false} onExitComplete={handleRouteExitComplete}>
              <m.div
                key={location.pathname}
                className="route-view"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={EASE_OUT_FAST}
              >
                <Outlet />
              </m.div>
            </AnimatePresence>
          </div>
        </main>
      </div>

      <UploadPopup />
      <PlayerBar />
    </div>
  )
}
