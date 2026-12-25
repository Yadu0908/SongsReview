import {
  ChevronDown,
  ExternalLink,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useEffect, useRef, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { glowStyle, useCoverPalette } from '../hooks/useCoverPalette.ts'
import { usePlayer } from '../hooks/usePlayer.ts'
import { formatDuration } from '../utils/format.ts'
import { Equaliser } from './Equaliser.tsx'

interface FullscreenPlayerProps {
  open: boolean
  onClose: () => void
}

export function FullscreenPlayer({ open, onClose }: FullscreenPlayerProps) {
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

  const closeBtnRef = useRef<HTMLButtonElement | null>(null)
  const coverGlow = useCoverPalette(currentSong)

  useEffect(() => {
    if (!open) {
      return
    }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeBtnRef.current?.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, onClose])

  if (!currentSong) {
    return null
  }

  const safeDuration = duration > 0 ? duration : 0
  const seekPercent = safeDuration > 0 ? Math.min(100, (currentTime / safeDuration) * 100) : 0
  const effectiveVolume = isMuted ? 0 : volume
  const volumePercent = Math.round(effectiveVolume * 100)

  const seekStyle = { '--range-fill': `${seekPercent}%` } as CSSProperties
  const volumeStyle = { '--range-fill': `${volumePercent}%` } as CSSProperties
  const VolumeIcon =
    effectiveVolume === 0 ? VolumeX : effectiveVolume < 0.5 ? Volume1 : Volume2

  return (
    <div
      className={open ? 'fs-player is-open' : 'fs-player'}
      style={glowStyle(coverGlow)}
      role="dialog"
      aria-modal="true"
      aria-label="Full screen player"
      aria-hidden={!open}
    >
      <div className="fs-player__backdrop" aria-hidden="true" />
      <div className="fs-player__inner">
        <div className="fs-player__topbar">
          <button
            ref={closeBtnRef}
            type="button"
            className="icon-btn icon-btn--outlined"
            onClick={onClose}
            aria-label="Close full screen player"
            tabIndex={open ? 0 : -1}
          >
            <ChevronDown size={20} aria-hidden="true" />
          </button>
          <span className="fs-player__label">Now playing</span>
          <Link
            to={`/song/${encodeURIComponent(currentSong.id)}`}
            className="icon-btn icon-btn--outlined"
            onClick={onClose}
            aria-label={`Open ${currentSong.title} page`}
            title="Open song page"
            tabIndex={open ? 0 : -1}
          >
            <ExternalLink size={16} aria-hidden="true" />
          </Link>
        </div>

        <div className="fs-player__art-wrap">
          <img
            src={currentSong.coverUrl}
            alt={`Cover art for ${currentSong.title}`}
            className="fs-player__art"
            width={400}
            height={400}
          />
        </div>

        <div className="fs-player__meta">
          <h2 className="fs-player__title">{currentSong.title}</h2>
          <div className="fs-player__status">
            {playbackError ? (
              <span className="fs-player__error" role="alert">
                {playbackError}
              </span>
            ) : (
              <>
                <Equaliser playing={isPlaying} />
                <span>
                  {isPlaying ? 'Playing' : 'Paused'}
                </span>
                <span className="fs-player__format">{currentSong.audioFormat}</span>
              </>
            )}
          </div>
        </div>

        <div className="fs-player__timeline">
          <input
            type="range"
            className="studio-range"
            style={seekStyle}
            min={0}
            max={safeDuration || 1}
            step={0.1}
            value={Math.min(currentTime, safeDuration || 0)}
            disabled={safeDuration === 0}
            onChange={(event) => seekTo(Number(event.target.value))}
            aria-label="Seek"
            aria-valuetext={`${formatDuration(currentTime)} of ${formatDuration(safeDuration)}`}
            tabIndex={open ? 0 : -1}
          />
          <div className="fs-player__times num">
            <span>{formatDuration(currentTime)}</span>
            <span>{formatDuration(safeDuration)}</span>
          </div>
        </div>

        <div className="fs-player__controls">
          <button
            type="button"
            className="icon-btn fs-player__skip-btn"
            onClick={playPrevious}
            aria-label="Previous song"
            tabIndex={open ? 0 : -1}
          >
            <SkipBack size={22} fill="currentColor" aria-hidden="true" />
          </button>

          <button
            type="button"
            className="fs-player__play-btn"
            onClick={togglePlayPause}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            tabIndex={open ? 0 : -1}
          >
            {isPlaying ? (
              <Pause size={26} fill="currentColor" aria-hidden="true" />
            ) : (
              <Play size={26} fill="currentColor" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            className="icon-btn fs-player__skip-btn"
            onClick={playNext}
            aria-label="Next song"
            tabIndex={open ? 0 : -1}
          >
            <SkipForward size={22} fill="currentColor" aria-hidden="true" />
          </button>
        </div>

        <div className="fs-player__volume">
          <button
            type="button"
            className="icon-btn"
            onClick={toggleMute}
            aria-label={isMuted || volume === 0 ? 'Unmute volume' : 'Mute volume'}
            tabIndex={open ? 0 : -1}
          >
            <VolumeIcon size={18} aria-hidden="true" />
          </button>
          <input
            type="range"
            className="studio-range"
            style={volumeStyle}
            min={0}
            max={1}
            step={0.01}
            value={effectiveVolume}
            onChange={(event) => setVolume(Number(event.target.value))}
            aria-label="Volume"
            aria-valuetext={`${volumePercent} percent`}
            tabIndex={open ? 0 : -1}
          />
        </div>
      </div>
    </div>
  )
}
