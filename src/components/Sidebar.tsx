import { Disc3, Info, Shield } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { useEffect, useRef } from 'react'
import { NavLink } from 'react-router-dom'
import { EASE_OUT_FAST, EASE_OUT_MED, SPRING_SNAPPY } from '../utils/motionPresets.ts'
import { MenuMorphIcon } from './MenuMorphIcon.tsx'
import { ThemeSwitcher } from './ThemeSwitcher.tsx'

interface SidebarProps {
  collapsed: boolean
  isDesktop: boolean
  onToggleCollapse: () => void
  mobileOpen: boolean
  onCloseMobile: () => void
}

export function Sidebar({
  collapsed,
  isDesktop,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (!mobileOpen) {
      return
    }
    closeBtnRef.current?.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseMobile()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [mobileOpen, onCloseMobile])

  const showLabels = !collapsed || !isDesktop

  const sidebarClasses = [
    'sidebar',
    collapsed && isDesktop ? 'is-collapsed' : '',
    mobileOpen ? 'is-mobile-open' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <>
      <AnimatePresence>
        {!isDesktop && mobileOpen ? (
          <m.div
            key="sidebar-backdrop"
            className="sidebar-backdrop"
            onClick={onCloseMobile}
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={EASE_OUT_FAST}
          />
        ) : null}
      </AnimatePresence>

      <m.aside
        className={sidebarClasses}
        aria-label="Primary navigation"
        aria-hidden={!isDesktop && !mobileOpen}
        initial={false}
        animate={
          isDesktop
            ? { width: collapsed ? 68 : 256, x: 0 }
            : { x: mobileOpen ? 0 : '-104%' }
        }
        transition={isDesktop ? EASE_OUT_MED : SPRING_SNAPPY}
        style={{
          width: isDesktop ? undefined : 272,
          pointerEvents: isDesktop || mobileOpen ? 'auto' : 'none',
        }}
      >
        <div className="sidebar__top">
          <div className="sidebar__head">
            <m.button
              type="button"
              className="icon-btn sidebar__collapse-btn"
              onClick={onToggleCollapse}
              aria-expanded={!collapsed}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              whileTap={{ scale: 0.9 }}
              transition={SPRING_SNAPPY}
            >
              <MenuMorphIcon open={!collapsed} />
            </m.button>

            <m.button
              ref={closeBtnRef}
              type="button"
              className="icon-btn sidebar__close-btn"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              whileTap={{ scale: 0.9 }}
              transition={SPRING_SNAPPY}
            >
              <MenuMorphIcon open={mobileOpen} />
            </m.button>

            <AnimatePresence initial={false}>
              {showLabels ? (
                <m.div
                  key="sidebar-brand"
                  className="sidebar__brand-wrap"
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -6 }}
                  transition={EASE_OUT_FAST}
                >
                  <NavLink
                    to="/"
                    className="sidebar__brand"
                    onClick={onCloseMobile}
                    aria-label="SongReviewWeb home"
                  >
                    <span className="sidebar__logo" aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="20" height="20" fill="none">
                        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.75" />
                        <circle cx="12" cy="12" r="2.75" fill="currentColor" />
                      </svg>
                    </span>
                    <span className="sidebar__wordmark">SongReviewWeb</span>
                  </NavLink>
                </m.div>
              ) : null}
            </AnimatePresence>
          </div>

          <nav className="sidebar__nav" aria-label="Main">
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                isActive ? 'sidebar__link is-active' : 'sidebar__link'
              }
              onClick={onCloseMobile}
              title={collapsed && isDesktop ? 'Songs' : undefined}
            >
              <Disc3 size={18} aria-hidden="true" />
              {showLabels ? <span className="sidebar__label">Songs</span> : null}
            </NavLink>
            <NavLink
              to="/about"
              className={({ isActive }) =>
                isActive ? 'sidebar__link is-active' : 'sidebar__link'
              }
              onClick={onCloseMobile}
              title={collapsed && isDesktop ? 'About' : undefined}
            >
              <Info size={18} aria-hidden="true" />
              {showLabels ? <span className="sidebar__label">About</span> : null}
            </NavLink>
          </nav>
        </div>

        <div className="sidebar__bottom">
          <div className="sidebar__theme">
            <ThemeSwitcher compact={collapsed && isDesktop} />
          </div>
          <NavLink
            to="/admin"
            className={({ isActive }) =>
              isActive ? 'sidebar__link is-active' : 'sidebar__link'
            }
            onClick={onCloseMobile}
            title={collapsed && isDesktop ? 'Admin' : undefined}
          >
            <Shield size={18} aria-hidden="true" />
            {showLabels ? <span className="sidebar__label">Admin</span> : null}
          </NavLink>
        </div>
      </m.aside>
    </>
  )
}
