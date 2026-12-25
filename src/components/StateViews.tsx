import { AlertCircle, Disc3, RotateCcw } from 'lucide-react'
import type { ReactNode } from 'react'

export function SongsGridSkeleton() {
  return (
    <div className="songs-sections" role="status" aria-label="Loading songs">
      <section className="songs-section">
        <div className="skeleton skeleton--heading" />
        <div className="songs-grid">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="song-card-skeleton">
              <div className="skeleton song-card-skeleton__cover" />
              <div className="skeleton song-card-skeleton__title" />
              <div className="skeleton song-card-skeleton__meta" />
            </div>
          ))}
        </div>
      </section>
      <span className="visually-hidden">Loading songs…</span>
    </div>
  )
}

export function SongDetailSkeleton() {
  return (
    <div className="detail-layout" role="status" aria-label="Loading song">
      <div className="skeleton detail-skeleton__cover" />
      <div className="detail-skeleton__info">
        <div className="skeleton detail-skeleton__title" />
        <div className="skeleton detail-skeleton__line" />
        <div className="skeleton detail-skeleton__line detail-skeleton__line--short" />
        <div className="detail-skeleton__actions">
          <div className="skeleton detail-skeleton__btn" />
          <div className="skeleton detail-skeleton__btn" />
        </div>
      </div>
      <span className="visually-hidden">Loading song details…</span>
    </div>
  )
}

interface EmptyStateProps {
  title: string
  description: string
  action?: ReactNode
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="state-panel">
      <span className="state-panel__icon" aria-hidden="true">
        <Disc3 size={22} />
      </span>
      <h2 className="state-panel__title">{title}</h2>
      <p className="state-panel__text">{description}</p>
      {action ? <div className="state-panel__action">{action}</div> : null}
    </div>
  )
}

interface ErrorStateProps {
  title?: string
  description: string
  onRetry?: () => void
}

export function ErrorState({
  title = 'Could not load songs',
  description,
  onRetry,
}: ErrorStateProps) {
  return (
    <div className="state-panel state-panel--error" role="alert">
      <span className="state-panel__icon" aria-hidden="true">
        <AlertCircle size={22} />
      </span>
      <h2 className="state-panel__title">{title}</h2>
      <p className="state-panel__text">{description}</p>
      {onRetry ? (
        <div className="state-panel__action">
          <button type="button" className="btn" onClick={onRetry}>
            <RotateCcw size={15} aria-hidden="true" />
            <span>Try again</span>
          </button>
        </div>
      ) : null}
    </div>
  )
}
