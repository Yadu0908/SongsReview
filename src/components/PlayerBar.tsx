import {
  ChevronUp,
  Disc3,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type MouseEvent,
} from 'react'
import { glowStyle, useCoverPalette } from '../hooks/useCoverPalette.ts'
import { usePlayer } from '../hooks/usePlayer.ts'
import { formatDuration } from '../utils/format.ts'
import { COVER_LAYOUT_TRANSITION, EASE_OUT_FAST, SPRING_SNAPPY } from '../utils/motionPresets.ts'
import { Equaliser } from './Equaliser.tsx'
import { ExpandedPlayer } from './ExpandedPlayer.tsx'
import { PlayPauseIcon } from './PlayPauseIcon.tsx'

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
    setVolume,
    toggleMute,
  } = usePlayer()

  const [volumeOpen, setVolumeOpen] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)
  const expandBtnRef = useRef<HTMLButtonElement | null>(null)
  const coverGlow = useCoverPalette(currentSong)

  const handleCloseExpanded = useCallback(() => {
    setIsExpanded(false)
    expandBtnRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!currentSong && isExpanded) {
      const timer = window.setTimeout(() => setIsExpanded(false), 0)
      return () => window.clearTimeout(timer)
    }
    return undefined
  }, [currentSong, isExpanded])

  const safeDuration = duration > 0 ? duration : 0
  const progressRatio = safeDuration > 0 ? Math.min(1, currentTime / safeDuration) : 0
  const effectiveVolume = isMuted ? 0 : volume
  const volumePercent = Math.round(effectiveVolume * 100)
  const volumeStyle = { '--range-fill': `${volumePercent}%` } as CSSProperties

  const VolumeIcon =
    effectiveVolume === 0 ? VolumeX : effectiveVolume < 0.5 ? Volume1 : Volume2

  const handleBarClick = (event: MouseEvent<HTMLElement>) => {
    if (!currentSong) {
      return
    }
    const target = event.target as Element | null
    if (target?.closest('button, a, input, [data-player-control]')) {
      return
    }
    setIsExpanded(true)
  }

  const handleVolumeBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setVolumeOpen(false)
    }
  }

  const barClasses = [
    'player-bar',
    currentSong ? 'has-song' : '',
    isPlaying ? 'is-playing' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <>
      <footer
        className={barClasses}
        style={glowStyle(coverGlow)}
        aria-label="Audio player"
        onClick={handleBarClick}
      >
      <div className="player-bar__glow" aria-hidden="true" />

      {/* Thin edge-hugging progress line */}
      <div className="player-bar__progress-track" aria-hidden="true">
        <div
          className="player-bar__progress-fill"
          style={{ transform: `scaleX(${progressRatio})` }}
        />
      </div>

      <div className="player-bar__track">
        {currentSong ? (
          <>
            <div className="player-bar__cover-slot">
              {!isExpanded ? (
                <m.img
                  layoutId="active-song-cover"
                  transition={COVER_LAYOUT_TRANSITION}
                  src={currentSong.coverUrl}
                  alt={`Cover for ${currentSong.title}`}
                  className="player-bar__cover"
                  width={48}
                  height={48}
                />
              ) : (
                <div className="player-bar__cover player-bar__cover--ghost" aria-hidden="true" />
              )}
            </div>
            <div className="player-bar__meta">
              <span className="player-bar__title">{currentSong.title}</span>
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
                    <span className="player-bar__meta-time num">
                      {formatDuration(currentTime)} / {formatDuration(safeDuration)}
                    </span>
                  </>
                )}
              </span>
            </div>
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

      <div className="player-bar__controls" data-player-control>
        <m.button
          type="button"
          className="icon-btn player-bar__skip-btn"
          onClick={playPrevious}
          disabled={!currentSong}
          aria-label="Previous song"
          whileTap={{ scale: 0.9 }}
          transition={SPRING_SNAPPY}
        >
          <SkipBack size={17} fill="currentColor" aria-hidden="true" />
        </m.button>

        <m.button
          type="button"
          className="player-bar__play-btn"
          onClick={togglePlayPause}
          disabled={!currentSong}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          whileTap={{ scale: 0.92 }}
          whileHover={currentSong ? { scale: 1.05 } : undefined}
          transition={SPRING_SNAPPY}
        >
          <PlayPauseIcon isPlaying={isPlaying} size={18} />
        </m.button>

        <m.button
          type="button"
          className="icon-btn player-bar__skip-btn"
          onClick={playNext}
          disabled={!currentSong}
          aria-label="Next song"
          whileTap={{ scale: 0.9 }}
          transition={SPRING_SNAPPY}
        >
          <SkipForward size={17} fill="currentColor" aria-hidden="true" />
        </m.button>
      </div>

      <div className="player-bar__right" data-player-control>
        <div
          className="player-bar__volume"
          onMouseEnter={() => setVolumeOpen(true)}
          onMouseLeave={() => setVolumeOpen(false)}
          onFocus={() => setVolumeOpen(true)}
          onBlur={handleVolumeBlur}
        >
          <AnimatePresence>
            {volumeOpen ? (
              <m.div
                className="player-bar__volume-popover"
                initial={{ opacity: 0, y: 6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.96 }}
                transition={EASE_OUT_FAST}
              >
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
              </m.div>
            ) : null}
          </AnimatePresence>

          <m.button
            type="button"
            className="icon-btn player-bar__mute-btn"
            onClick={toggleMute}
            aria-label={isMuted || volume === 0 ? 'Unmute volume' : 'Mute volume'}
            aria-expanded={volumeOpen}
            whileTap={{ scale: 0.9 }}
            transition={SPRING_SNAPPY}
          >
            <VolumeIcon size={17} aria-hidden="true" />
          </m.button>
        </div>

        <m.button
          ref={expandBtnRef}
          type="button"
          className="icon-btn player-bar__expand-btn"
          disabled={!currentSong}
          onClick={() => (isExpanded ? handleCloseExpanded() : setIsExpanded(true))}
          aria-label="Expand player"
          aria-expanded={isExpanded}
          title="Expand player"
          whileTap={{ scale: 0.9 }}
          transition={SPRING_SNAPPY}
        >
          <ChevronUp size={18} aria-hidden="true" />
        </m.button>
      </div>
      </footer>

      <ExpandedPlayer open={isExpanded} onClose={handleCloseExpanded} />
    </>
  )
}
