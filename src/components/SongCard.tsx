import { Pause, Play } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Song } from '../types/song.ts'
import { formatUploadDate } from '../utils/format.ts'

interface SongCardProps {
  song: Song
  isCurrent?: boolean
  isPlaying?: boolean
  onPlay?: (song: Song) => void
}

export function SongCard({
  song,
  isCurrent = false,
  isPlaying = false,
  onPlay,
}: SongCardProps) {
  const showPause = isCurrent && isPlaying

  return (
    <article className={isCurrent ? 'song-card is-current' : 'song-card'}>
      <div className="song-card__media">
        <Link
          to={`/song/${encodeURIComponent(song.id)}`}
          className="song-card__cover-link"
          aria-label={`Open ${song.title}`}
        >
          <img
            src={song.coverUrl}
            alt={`Cover art for ${song.title}`}
            className="song-card__cover"
            loading="lazy"
            decoding="async"
            width={400}
            height={400}
          />
        </Link>
        {onPlay ? (
          <button
            type="button"
            className="song-card__play-btn"
            onClick={() => onPlay(song)}
            aria-label={showPause ? `Pause ${song.title}` : `Play ${song.title}`}
            aria-pressed={showPause}
          >
            {showPause ? (
              <Pause size={18} fill="currentColor" aria-hidden="true" />
            ) : (
              <Play size={18} fill="currentColor" aria-hidden="true" />
            )}
          </button>
        ) : null}
      </div>

      <div className="song-card__body">
        <h3 className="song-card__title">
          <Link to={`/song/${encodeURIComponent(song.id)}`} className="song-card__title-link">
            {song.title}
          </Link>
        </h3>
        <time className="song-card__date num" dateTime={song.uploadedAt}>
          {formatUploadDate(song.uploadedAt)}
        </time>
      </div>
    </article>
  )
}
