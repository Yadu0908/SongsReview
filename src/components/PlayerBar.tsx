import {
  ChevronUp,
  Disc3,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { glowStyle, useCoverPalette } from '../hooks/useCoverPalette.ts'
import { usePlayer } from '../hooks/usePlayer.ts'
import { formatDuration } from '../utils/format.ts'
import { Equaliser } from './Equaliser.tsx'
import { FullscreenPlayer } from './FullscreenPlayer.tsx'

export function PlayerBar() {
  const {
    currentSong,
    isPlaying,
    currentTime,
    duration,
    volume,
    isMuted,
    playbackError,
    togglePlayPause,
    playPrevious,
    playNext,
    seekTo,
    setVolume,
    toggleMute,
  } = usePlayer()

  const [isExpanded, setIsExpanded] = useState(false)
  const expandBtnRef = useRef<HTMLButtonElement | null>(null)
  const coverGlow = useCoverPalette(currentSong)

  const handleCloseExpanded = useCallback(() => {
    setIsExpanded(false)
    expandBtnRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!currentSong && isExpanded) {
      // Closing fullscreen player only when the track disappears externally.
      const timer = window.setTimeout(() => setIsExpanded(false), 0)
      return () => window.clearTimeout(timer)
    }
    return undefined
  }, [currentSong, isExpanded])

  const safeDuration = duration > 0 ? duration : 0
  const seekPercent = safeDuration > 0 ? Math.min(100, (currentTime / safeDuration) * 100) : 0
  const effectiveVolume = isMuted ? 0 : volume
  const volumePercent = Math.round(effectiveVolume * 100)

  const seekStyle = { '--range-fill': `${seekPercent}%` } as CSSProperties
  const volumeStyle = { '--range-fill': `${volumePercent}%` } as CSSProperties

  const VolumeIcon =
    effectiveVolume === 0 ? VolumeX : effectiveVolume < 0.5 ? Volume1 : Volume2

  const barClasses = ['player-bar', isPlaying ? 'is-playing' : ''].filter(Boolean).join(' ')

  return (
    <>
      <footer
        className={barClasses}
        style={glowStyle(coverGlow)}
        aria-label="Audio player"
      >
        <div className="player-bar__glow" aria-hidden="true" />

        <div className="player-bar__track">
          {currentSong ? (
            <>
              <div className="player-bar__track-desktop">
                <Link
                  to={`/song/${encodeURIComponent(currentSong.id)}`}
                  className="player-bar__cover-link"
                  aria-label={`Open ${currentSong.title}`}
                >
                  <img
                    src={currentSong.coverUrl}
                    alt={`Cover for ${currentSong.title}`}
                    className="player-bar__cover"
                    width={48}
                    height={48}
                  />
                </Link>
                <div className="player-bar__meta">
                  <Link
                    to={`/song/${encodeURIComponent(currentSong.id)}`}
                    className="player-bar__title"
                  >
                    {currentSong.title}
                  </Link>
                  <span
                    className={
                      playbackError ? 'player-bar__sub player-bar__sub--error' : 'player-bar__sub'
                    }
                    role={playbackError ? 'alert' : undefined}
                  >
                    {playbackError ? (
                      playbackError
                    ) : (
                      <>
                        <Equaliser playing={isPlaying} />
                        <span>{isPlaying ? 'Playing' : 'Paused'}</span>
                        <span>{currentSong.audioFormat}</span>
                      </>
                    )}
                  </span>
                </div>
              </div>

              <button
                ref={expandBtnRef}
                type="button"
                className="player-bar__track-mobile"
                onClick={() => setIsExpanded(true)}
                aria-label={`Expand player for ${currentSong.title}`}
                aria-expanded={isExpanded}
              >
                <img
                  src={currentSong.coverUrl}
                  alt=""
                  className="player-bar__cover"
                  width={42}
                  height={42}
                />
                <span className="player-bar__meta">
                  <span className="player-bar__title">{currentSong.title}</span>
                  <span className="player-bar__sub">
                    {playbackError ? (
                      playbackError
                    ) : (
                      <>
                        <Equaliser playing={isPlaying} />
                        <span>{isPlaying ? 'Playing' : 'Paused'}</span>
                      </>
                    )}
                  </span>
                </span>
                <ChevronUp size={16} className="player-bar__expand-icon" aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              <div className="player-bar__cover player-bar__cover--empty" aria-hidden="true">
                <Disc3 size={20} />
              </div>
              <div className="player-bar__meta">
                <span className="player-bar__title player-bar__title--idle">Nothing playing</span>
                <span className="player-bar__sub">Pick a song to start listening</span>
              </div>
            </>
          )}
        </div>

        <div className="player-bar__center">
          <div className="player-bar__controls">
            <button
              type="button"
              className="icon-btn"
              onClick={playPrevious}
              disabled={!currentSong}
              aria-label="Previous song"
            >
              <SkipBack size={17} fill="currentColor" aria-hidden="true" />
            </button>

            <button
              type="button"
              className="player-bar__play-btn"
              onClick={togglePlayPause}
              disabled={!currentSong}
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? (
                <Pause size={18} fill="currentColor" aria-hidden="true" />
              ) : (
                <Play size={18} fill="currentColor" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={playNext}
              disabled={!currentSong}
              aria-label="Next song"
            >
              <SkipForward size={17} fill="currentColor" aria-hidden="true" />
            </button>
          </div>

          <div className="player-bar__timeline">
            <span className="player-bar__time num">{formatDuration(currentTime)}</span>
            <input
              type="range"
              className="studio-range"
              style={seekStyle}
              min={0}
              max={safeDuration || 1}
              step={0.1}
              value={Math.min(currentTime, safeDuration || 0)}
              disabled={!currentSong || safeDuration === 0}
              onChange={(event) => seekTo(Number(event.target.value))}
              aria-label="Seek"
              aria-valuetext={`${formatDuration(currentTime)} of ${formatDuration(safeDuration)}`}
            />
            <span className="player-bar__time num">{formatDuration(safeDuration)}</span>
          </div>
        </div>

        <div className="player-bar__volume">
          <button
            type="button"
            className="icon-btn player-bar__mute-btn"
            onClick={toggleMute}
            aria-label={isMuted || volume === 0 ? 'Unmute volume' : 'Mute volume'}
          >
            <VolumeIcon size={16} aria-hidden="true" />
          </button>
          <input
            type="range"
            className="studio-range player-bar__volume-range"
            style={volumeStyle}
            min={0}
            max={1}
            step={0.01}
            value={effectiveVolume}
            onChange={(event) => setVolume(Number(event.target.value))}
            aria-label="Volume"
            aria-valuetext={`${volumePercent} percent`}
          />
        </div>
      </footer>

      <FullscreenPlayer open={isExpanded} onClose={handleCloseExpanded} />
    </>
  )
}
