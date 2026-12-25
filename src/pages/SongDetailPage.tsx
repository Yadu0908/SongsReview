import { ArrowLeft, Check, Link2, Play } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { EmptyState, ErrorState, SongDetailSkeleton } from '../components/StateViews.tsx'
import { useCopyLink } from '../hooks/useCopyLink.ts'
import { useSong } from '../hooks/useSongs.ts'
import { formatDuration, formatFileSize, formatUploadDate } from '../utils/format.ts'

export function SongDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { data: song, isLoading, isError, error, refetch } = useSong(id, false)
  const { copiedId, copyError, copySongLink } = useCopyLink()

  const isCopied = song !== null && song !== undefined && copiedId === song.id

  return (
    <section className="detail-page" aria-label="Song details">
      <Link to="/" className="detail-back">
        <ArrowLeft size={16} aria-hidden="true" />
        <span>Back to songs</span>
      </Link>

      {isLoading ? <SongDetailSkeleton /> : null}

      {isError ? (
        <ErrorState
          title="Could not load song"
          description={
            error instanceof Error ? error.message : 'Something went wrong while loading this track.'
          }
          onRetry={() => void refetch()}
        />
      ) : null}

      {!isLoading && !isError && !song ? (
        <EmptyState
          title="Song unavailable"
          description="This track could not be found or is currently hidden."
          action={
            <Link to="/" className="btn btn--primary">
              Browse songs
            </Link>
          }
        />
      ) : null}

      {!isLoading && !isError && song ? (
        <div className="detail-layout">
          <div className="detail-cover-wrap">
            <img
              src={song.coverUrl}
              alt={`Cover art for ${song.title}`}
              className="detail-cover"
              loading="lazy"
              decoding="async"
              width={400}
              height={400}
            />
          </div>

          <div className="detail-info">
            <h1 className="detail-title">{song.title}</h1>

            <dl className="detail-meta">
              <div className="detail-meta__item">
                <dt className="visually-hidden">Uploaded</dt>
                <dd className="num">
                  <time dateTime={song.uploadedAt}>{formatUploadDate(song.uploadedAt)}</time>
                </dd>
              </div>
              <div className="detail-meta__item">
                <dt className="visually-hidden">Format</dt>
                <dd>{song.audioFormat}</dd>
              </div>
              {song.durationSeconds > 0 ? (
                <div className="detail-meta__item">
                  <dt className="visually-hidden">Duration</dt>
                  <dd className="num">{formatDuration(song.durationSeconds)}</dd>
                </div>
              ) : null}
              <div className="detail-meta__item">
                <dt className="visually-hidden">File size</dt>
                <dd className="num">{formatFileSize(song.fileSizeBytes)}</dd>
              </div>
            </dl>

            {song.description ? (
              <p className="detail-description">{song.description}</p>
            ) : (
              <p className="detail-description detail-description--empty">
                No notes added for this track yet.
              </p>
            )}

            <div className="detail-actions">
              <button type="button" className="btn btn--primary detail-play-btn" disabled>
                <Play size={16} fill="currentColor" aria-hidden="true" />
                <span>Play</span>
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => void copySongLink(song.id)}
              >
                {isCopied ? (
                  <>
                    <Check size={16} aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Link2 size={16} aria-hidden="true" />
                    <span>Copy link</span>
                  </>
                )}
              </button>
            </div>

            {copyError ? (
              <p className="field__error" role="alert">
                {copyError}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  )
}
