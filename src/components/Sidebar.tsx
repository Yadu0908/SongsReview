import { Disc3, Menu, Shield, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { NavLink } from 'react-router-dom'
import { ThemeSwitcher } from './ThemeSwitcher.tsx'

interface SidebarProps {
  collapsed: boolean
  onToggleCollapse: () => void
  mobileOpen: boolean
  onCloseMobile: () => void
}

export function Sidebar({
  collapsed,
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

  const sidebarClasses = [
    'sidebar',
    collapsed ? 'is-collapsed' : '',
    mobileOpen ? 'is-mobile-open' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <>
      <div
        className={mobileOpen ? 'sidebar-backdrop is-visible' : 'sidebar-backdrop'}
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <aside className={sidebarClasses} aria-label="Primary navigation">
        <div className="sidebar__top">
          <div className="sidebar__head">
            <button
              type="button"
              className="icon-btn sidebar__collapse-btn"
              onClick={onToggleCollapse}
              aria-expanded={!collapsed}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              <Menu size={18} aria-hidden="true" />
            </button>
            <button
              ref={closeBtnRef}
              type="button"
              className="icon-btn sidebar__close-btn"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
            >
              <X size={18} aria-hidden="true" />
            </button>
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
          </div>

          <nav className="sidebar__nav" aria-label="Main">
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                isActive ? 'sidebar__link is-active' : 'sidebar__link'
              }
              onClick={onCloseMobile}
              title={collapsed ? 'Songs' : undefined}
            >
              <Disc3 size={18} aria-hidden="true" />
              <span className="sidebar__label">Songs</span>
            </NavLink>
          </nav>
        </div>

        <div className="sidebar__bottom">
          <div className="sidebar__theme">
            <ThemeSwitcher compact={collapsed && !mobileOpen} />
          </div>
          <NavLink
            to="/admin"
            className={({ isActive }) =>
              isActive ? 'sidebar__link is-active' : 'sidebar__link'
            }
            onClick={onCloseMobile}
            title={collapsed ? 'Admin' : undefined}
          >
            <Shield size={18} aria-hidden="true" />
            <span className="sidebar__label">Admin</span>
          </NavLink>
        </div>
      </aside>
    </>
  )
}
