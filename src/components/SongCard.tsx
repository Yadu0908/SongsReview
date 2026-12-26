import * as m from 'motion/react-m'
import { Link } from 'react-router-dom'
import type { Song } from '../types/song.ts'
import { formatUploadDate } from '../utils/format.ts'
import { EASE_OUT_MED, SPRING_SNAPPY, STAGGER_STEP, VIEWPORT_ONCE } from '../utils/motionPresets.ts'
import { CoverImage } from './CoverImage.tsx'
import { Equaliser } from './Equaliser.tsx'
import { PlayPauseIcon } from './PlayPauseIcon.tsx'

interface SongCardProps {
  song: Song
  index?: number
  isCurrent?: boolean
  isPlaying?: boolean
  isBuffering?: boolean
  onPlay?: (song: Song) => void
}

export function SongCard({
  song,
  index = 0,
  isCurrent = false,
  isPlaying = false,
  isBuffering = false,
  onPlay,
}: SongCardProps) {
  const showPause = isCurrent && isPlaying

  return (
    <m.div
      className="song-card-reveal"
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={VIEWPORT_ONCE}
      transition={{ ...EASE_OUT_MED, delay: Math.min(index, 6) * STAGGER_STEP }}
    >
      <m.article
        className={isCurrent ? 'song-card is-current' : 'song-card'}
        whileHover={{ y: -4 }}
        whileTap={{ scale: 0.985 }}
        transition={SPRING_SNAPPY}
      >
      <div className="song-card__media">
        <Link
          to={`/song/${encodeURIComponent(song.id)}`}
          className="song-card__cover-link"
          aria-label={`Open ${song.title}`}
        >
          <CoverImage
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
          <m.button
            type="button"
            className="song-card__play-btn"
            onClick={() => onPlay(song)}
            aria-label={showPause ? `Pause ${song.title}` : `Play ${song.title}`}
            aria-pressed={showPause}
            whileTap={{ scale: 0.9 }}
            whileHover={{ scale: 1.06 }}
            transition={SPRING_SNAPPY}
          >
            <PlayPauseIcon isPlaying={showPause} isLoading={isCurrent && isBuffering} size={17} />
          </m.button>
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
      </m.article>
    </m.div>
  )
}
