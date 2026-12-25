import { Pause, Play } from 'lucide-react'
import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import type { Song } from '../types/song.ts'
import { formatUploadDate } from '../utils/format.ts'
import { Equaliser } from './Equaliser.tsx'

interface SongCardProps {
  song: Song
  index?: number
  isCurrent?: boolean
  isPlaying?: boolean
  onPlay?: (song: Song) => void
}

export function SongCard({
  song,
  index = 0,
  isCurrent = false,
  isPlaying = false,
  onPlay,
}: SongCardProps) {
  const showPause = isCurrent && isPlaying
  const cardStyle = {
    '--stagger-index': String(Math.min(index, 8)),
  } as CSSProperties

  return (
    <article
      className={isCurrent ? 'song-card is-current' : 'song-card'}
      style={cardStyle}
    >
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
              <Pause size={17} fill="currentColor" aria-hidden="true" />
            ) : (
              <Play size={17} fill="currentColor" aria-hidden="true" />
            )}
          </button>
        ) : null}
      </div>

      <div className="song-card__body">
        <div className="song-card__title-row">
          {isCurrent ? <Equaliser playing={isPlaying} /> : null}
          <h3 className="song-card__title">
            <Link to={`/song/${encodeURIComponent(song.id)}`} className="song-card__title-link">
              {song.title}
            </Link>
          </h3>
        </div>
        <time className="song-card__date num" dateTime={song.uploadedAt}>
          {formatUploadDate(song.uploadedAt)}
        </time>
      </div>
    </article>
  )
}
