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
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { useLocation } from 'react-router-dom'
import { usePlayer } from '../hooks/usePlayer.ts'
import { useSongs } from '../hooks/useSongs.ts'
import { formatDuration } from '../utils/format.ts'
import {
  COVER_LAYOUT_TRANSITION,
  EASE_OUT_FAST,
  SPRING_GENTLE,
  SPRING_SNAPPY,
} from '../utils/motionPresets.ts'
import { Equaliser } from './Equaliser.tsx'
import { ExpandedPlayer } from './ExpandedPlayer.tsx'
import { MiniSeekBar } from './MiniSeekBar.tsx'
import { PlayPauseIcon } from './PlayPauseIcon.tsx'

export function PlayerBar() {
  const location = useLocation()
  const isAboutRoute = location.pathname === '/about'

  const {
    currentSong,
    isPlaying,
    currentTime,
    duration,
    volume,
    isMuted,
    playbackError,
    playSong,
    togglePlayPause,
    playPrevious,
    playNext,
    seekTo,
    setVolume,
    toggleMute,
  } = usePlayer()

  const { data: publicSongs } = useSongs(false)

  const orderedSongs = useMemo(() => {
    if (!publicSongs) {
      return []
    }
    return [...publicSongs].sort(
      (a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime(),
    )
  }, [publicSongs])

  const latestSong = orderedSongs[0] ?? null
  const cornerSong = currentSong ?? latestSong
  const isCornerShowingCurrent = currentSong !== null && cornerSong?.id === currentSong.id
  const isCornerPlaying = isCornerShowingCurrent && isPlaying

  const [volumeOpen, setVolumeOpen] = useState(false)
  const [isDraggingVolume, setIsDraggingVolume] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)
  const [cornerSize, setCornerSize] = useState({ width: 256, height: 64 })

  const cornerRef = useRef<HTMLElement | null>(null)
  const volumeWrapRef = useRef<HTMLDivElement | null>(null)
  const volumeBtnRef = useRef<HTMLButtonElement | null>(null)
  const expandBtnRef = useRef<HTMLButtonElement | null>(null)
  const hoverCloseTimerRef = useRef<number | null>(null)

  const clearHoverCloseTimer = useCallback(() => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current)
      hoverCloseTimerRef.current = null
    }
  }, [])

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

  useEffect(() => {
    if (!isAboutRoute || !cornerRef.current) {
      return
    }
    const el = cornerRef.current
    const updateSize = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        setCornerSize({ width: Math.round(rect.width), height: Math.round(rect.height) })
      }
    }
    updateSize()
    if (typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(updateSize)
    observer.observe(el)
    return () => observer.disconnect()
  }, [isAboutRoute, cornerSong])

  useEffect(() => {
    return () => clearHoverCloseTimer()
  }, [clearHoverCloseTimer])

  useEffect(() => {
    if (!isDraggingVolume) {
      return
    }
    const endDrag = () => setIsDraggingVolume(false)
    window.addEventListener('pointerup', endDrag)
    window.addEventListener('pointercancel', endDrag)
    return () => {
      window.removeEventListener('pointerup', endDrag)
      window.removeEventListener('pointercancel', endDrag)
    }
  }, [isDraggingVolume])

  useEffect(() => {
    if (!volumeOpen) {
      return
    }
    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (isDraggingVolume) {
        return
      }
      if (!volumeWrapRef.current?.contains(event.target as Node | null)) {
        setVolumeOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setVolumeOpen(false)
        volumeBtnRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', handleOutsidePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [volumeOpen, isDraggingVolume])

  const safeDuration = duration > 0 ? duration : 0
  const progressRatio =
    isCornerShowingCurrent && safeDuration > 0
      ? Math.min(1, currentTime / safeDuration)
      : 0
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

  const handleCornerPlay = () => {
    if (!cornerSong) {
      return
    }
    if (isCornerShowingCurrent) {
      togglePlayPause()
    } else {
      playSong(cornerSong, orderedSongs)
    }
  }

  const handleCornerExpand = () => {
    if (!cornerSong) {
      return
    }
    if (!currentSong) {
      playSong(cornerSong, orderedSongs)
    }
    setIsExpanded(true)
  }

  const handleCornerClick = (event: MouseEvent<HTMLElement>) => {
    const target = event.target as Element | null
    if (target?.closest('button, a, input, [data-player-control]')) {
      return
    }
    handleCornerExpand()
  }

  const handleVolumePointerEnter = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse') {
      clearHoverCloseTimer()
      setVolumeOpen(true)
    }
  }

  const handleVolumePointerLeave = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || isDraggingVolume) {
      return
    }
    clearHoverCloseTimer()
    hoverCloseTimerRef.current = window.setTimeout(() => {
      if (!volumeWrapRef.current?.contains(document.activeElement)) {
        setVolumeOpen(false)
      }
    }, 160)
  }

  const handleVolumeBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (isDraggingVolume) {
      return
    }
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setVolumeOpen(false)
    }
  }

  const handleVolumeButtonClick = () => {
    if (!volumeOpen) {
      setVolumeOpen(true)
      return
    }
    toggleMute()
  }

  const barClasses = [
    'player-bar',
    currentSong ? 'has-song' : '',
    isPlaying ? 'is-playing' : '',
  ]
    .filter(Boolean)
    .join(' ')

  const ringStroke = 2.5
  const ringW = Math.max(10, cornerSize.width - ringStroke)
  const ringH = Math.max(10, cornerSize.height - ringStroke)
  const ringRadius = Math.min(18, ringH / 2)

  return (
    <>
      {isAboutRoute && cornerSong ? (
        <m.aside
          ref={cornerRef}
          layoutId="player-shell"
          transition={SPRING_GENTLE}
          className={isCornerPlaying ? 'corner-player is-playing' : 'corner-player'}
          aria-label="Audio player"
          onClick={handleCornerClick}
        >
          <svg
            className="corner-player__ring"
            viewBox={`0 0 ${cornerSize.width} ${cornerSize.height}`}
            aria-hidden="true"
          >
            <rect
              className="corner-player__ring-track"
              x={ringStroke / 2}
              y={ringStroke / 2}
              width={ringW}
              height={ringH}
              rx={ringRadius}
              ry={ringRadius}
              fill="none"
              strokeWidth={ringStroke}
            />
            <rect
              className="corner-player__ring-fill"
              x={ringStroke / 2}
              y={ringStroke / 2}
              width={ringW}
              height={ringH}
              rx={ringRadius}
              ry={ringRadius}
              fill="none"
              strokeWidth={ringStroke}
              pathLength={1}
              strokeDasharray="1"
              strokeDashoffset={1 - progressRatio}
            />
          </svg>

          <div className="corner-player__inner">
            <div className="corner-player__cover-slot">
              {!isExpanded ? (
                <m.img
                  layoutId="active-song-cover"
                  transition={COVER_LAYOUT_TRANSITION}
                  src={cornerSong.coverUrl}
                  alt={`Cover for ${cornerSong.title}`}
                  className="corner-player__cover"
                  width={42}
                  height={42}
                />
              ) : (
                <div className="corner-player__cover corner-player__cover--ghost" aria-hidden="true" />
              )}
            </div>

            <div className="corner-player__meta">
              <span className="corner-player__title" title={cornerSong.title}>
                {cornerSong.title}
              </span>
              <span className="corner-player__sub">
                {isCornerShowingCurrent ? (
                  <>
                    <Equaliser playing={isCornerPlaying} />
                    <span>{isCornerPlaying ? 'Playing' : 'Paused'}</span>
                  </>
                ) : (
                  <span>Latest drop</span>
                )}
              </span>
            </div>

            <div className="corner-player__actions" data-player-control>
              <m.button
                type="button"
                className="corner-player__play"
                onClick={handleCornerPlay}
                aria-label={
                  isCornerPlaying ? `Pause ${cornerSong.title}` : `Play ${cornerSong.title}`
                }
                whileTap={{ scale: 0.9 }}
                transition={SPRING_SNAPPY}
              >
                <PlayPauseIcon isPlaying={isCornerPlaying} size={17} />
              </m.button>

              <m.button
                ref={expandBtnRef}
                type="button"
                className="corner-player__expand"
                onClick={handleCornerExpand}
                aria-label="Expand player"
                aria-expanded={isExpanded}
                title="Expand player"
                whileTap={{ scale: 0.9 }}
                transition={SPRING_SNAPPY}
              >
                <ChevronUp size={18} aria-hidden="true" />
              </m.button>
            </div>
          </div>
        </m.aside>
      ) : (
        <m.footer
          layoutId="player-shell"
          transition={SPRING_GENTLE}
          className={barClasses}
          aria-label="Audio player"
          onClick={handleBarClick}
        >
          {/* Draggable edge-hugging seek line */}
          <MiniSeekBar
            currentTime={currentTime}
            duration={safeDuration}
            disabled={!currentSong}
            onSeek={seekTo}
          />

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
                  <span className="player-bar__title" title={currentSong.title}>
                    {currentSong.title}
                  </span>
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
              ref={volumeWrapRef}
              className="player-bar__volume"
              onPointerEnter={handleVolumePointerEnter}
              onPointerLeave={handleVolumePointerLeave}
              onFocus={() => setVolumeOpen(true)}
              onBlur={handleVolumeBlur}
            >
              <AnimatePresence>
                {volumeOpen ? (
                  <m.div
                    key="volume-vertical-popover"
                    className="player-bar__volume-popover"
                    initial={{ opacity: 0, y: 12, scale: 0.92 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 10, scale: 0.94 }}
                    transition={EASE_OUT_FAST}
                  >
                    <span className="player-bar__volume-value num" aria-hidden="true">
                      {volumePercent}%
                    </span>
                    <input
                      type="range"
                      className="volume-vertical"
                      style={volumeStyle}
                      min={0}
                      max={1}
                      step={0.01}
                      value={effectiveVolume}
                      onPointerDown={() => setIsDraggingVolume(true)}
                      onChange={(event) => setVolume(Number(event.target.value))}
                      aria-label="Volume"
                      aria-valuetext={`${volumePercent} percent`}
                    />
                  </m.div>
                ) : null}
              </AnimatePresence>

              <m.button
                ref={volumeBtnRef}
                type="button"
                className="icon-btn player-bar__mute-btn"
                onClick={handleVolumeButtonClick}
                aria-label={
                  !volumeOpen
                    ? 'Open volume control'
                    : isMuted || volume === 0
                      ? 'Unmute volume'
                      : 'Mute volume'
                }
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
        </m.footer>
      )}

      <ExpandedPlayer open={isExpanded} onClose={handleCloseExpanded} />
    </>
  )
}
