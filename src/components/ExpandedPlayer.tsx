import {
  AlignLeft,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  ListMusic,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { AnimatePresence, useDragControls, type PanInfo } from 'motion/react'
import * as m from 'motion/react-m'
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { Link } from 'react-router-dom'
import { useCopyLink } from '../hooks/useCopyLink.ts'
import { usePlayer, usePlayerBuffer, usePlayerTime } from '../hooks/usePlayer.ts'
import { useSong } from '../hooks/useSongs.ts'
import { downloadSong } from '../utils/download.ts'
import { formatBufferLabel, formatDuration, formatUploadDate } from '../utils/format.ts'
import { COVER_LAYOUT_TRANSITION, EASE_OUT_MED, SPRING_SNAPPY } from '../utils/motionPresets.ts'
import { Equaliser } from './Equaliser.tsx'
import { PlayPauseIcon } from './PlayPauseIcon.tsx'

interface ExpandedPlayerProps {
  open: boolean
  onClose: () => void
  openedFromQuery?: boolean
}

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 56rem)').matches : false,
  )

  useEffect(() => {
    const media = window.matchMedia('(max-width: 56rem)')
    const onChange = () => setIsMobile(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  return isMobile
}

export function ExpandedPlayer({ open, onClose, openedFromQuery = false }: ExpandedPlayerProps) {
  const {
    currentSong,
    upNext,
    isPlaying,
    isBuffering,
    autoplayBlocked,
    duration,
    volume,
    isMuted,
    shuffle,
    repeatMode,
    playbackError,
    retryPlayback,
    playFromQueue,
    togglePlayPause,
    playPrevious,
    playNext,
    seekTo,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
  } = usePlayer()
  const currentTime = usePlayerTime()
  const buffer = usePlayerBuffer()
  const { copiedId, copyError, copySongLink } = useCopyLink()

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const closeBtnRef = useRef<HTMLButtonElement | null>(null)
  const onCloseRef = useRef(onClose)
  const closedByPopstateRef = useRef(false)
  const closingForNavigationRef = useRef(false)
  const pushedHistoryRef = useRef(false)
  const dragControls = useDragControls()
  const isMobile = useIsMobileViewport()
  const { data: detailSong } = useSong(open && currentSong ? currentSong.id : undefined, false)
  const [desktopTab, setDesktopTab] = useState<'lyrics' | 'queue'>('lyrics')
  const [showMobileLyrics, setShowMobileLyrics] = useState(false)

  const lyrics =
    currentSong && detailSong?.id === currentSong.id ? (detailSong.lyrics?.trim() ?? '') : ''
  const hasLyrics = lyrics.length > 0
  const activeDesktopTab = hasLyrics ? desktopTab : 'queue'
  const mobileLyricsOpen = isMobile && hasLyrics && showMobileLyrics

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) {
      return
    }

    closedByPopstateRef.current = false
    closingForNavigationRef.current = false

    const root = document.documentElement
    root.classList.add('is-scroll-locked')
    document.body.classList.add('is-scroll-locked')
    closeBtnRef.current?.focus()

    // Only push a synthetic history entry when opened from the bar; when opened from
    // ?view=player, closing replaces the query param so we land cleanly on /song/:id.
    if (!openedFromQuery) {
      window.history.pushState({ srwExpandedPlayer: true }, '')
      pushedHistoryRef.current = true
    } else {
      pushedHistoryRef.current = false
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current()
      }
    }

    const handlePopState = () => {
      if (pushedHistoryRef.current) {
        pushedHistoryRef.current = false
        closedByPopstateRef.current = true
        onCloseRef.current()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('popstate', handlePopState)

    return () => {
      root.classList.remove('is-scroll-locked')
      document.body.classList.remove('is-scroll-locked')
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('popstate', handlePopState)
      if (
        pushedHistoryRef.current &&
        !closedByPopstateRef.current &&
        !closingForNavigationRef.current
      ) {
        pushedHistoryRef.current = false
        window.history.back()
      }
    }
  }, [open, openedFromQuery])

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 110 || info.velocity.y > 480) {
      onClose()
    }
  }

  const handleDragZonePointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (!isMobile) {
      return
    }
    const target = event.target as Element | null
    if (target?.closest('button, a, input, [data-player-control]')) {
      return
    }
    if ((scrollRef.current?.scrollTop ?? 0) <= 1) {
      dragControls.start(event)
    }
  }

  const safeDuration = duration > 0 ? duration : 0
  const seekPercent = safeDuration > 0 ? Math.min(100, (currentTime / safeDuration) * 100) : 0
  const effectiveVolume = isMuted ? 0 : volume
  const volumePercent = Math.round(effectiveVolume * 100)

  const seekStyle = {
    '--range-fill': `${seekPercent}%`,
    '--buffer-fill': `${buffer.bufferedPercent}%`,
  } as CSSProperties
  const volumeStyle = { '--range-fill': `${volumePercent}%` } as CSSProperties
  const VolumeIcon =
    effectiveVolume === 0 ? VolumeX : effectiveVolume < 0.5 ? Volume1 : Volume2
  const RepeatIcon = repeatMode === 'one' ? Repeat1 : Repeat
  const repeatLabel =
    repeatMode === 'off'
      ? 'Repeat off'
      : repeatMode === 'all'
        ? 'Repeat all'
        : 'Repeat one'

  return (
    <AnimatePresence>
      {open && currentSong ? (
        <m.div
          key="expanded-player"
          className="exp-player"
          role="dialog"
          aria-modal="true"
          aria-label="Expanded audio player"
          initial={{ opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 40 }}
          transition={EASE_OUT_MED}
          drag={isMobile ? 'y' : false}
          dragControls={dragControls}
          dragListener={false}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0.04, bottom: 0.55 }}
          onDragEnd={handleDragEnd}
        >
          {/* Opaque backdrop + small blurred cover art (no live backdrop-filter) */}
          <div className="exp-player__surface" aria-hidden="true">
            <img
              src={currentSong.coverUrl}
              alt=""
              className="exp-player__bg-cover"
              width={64}
              height={64}
              decoding="async"
            />
            <div className="exp-player__bg-scrim" />
          </div>

          <div ref={scrollRef} className="exp-player__scroll">
            <div className="exp-player__shell">
            <div
              className="exp-player__handle"
              aria-hidden="true"
              onPointerDown={handleDragZonePointerDown}
            />

            <header className="exp-player__topbar" onPointerDown={handleDragZonePointerDown}>
              <m.button
                ref={closeBtnRef}
                type="button"
                className="icon-btn icon-btn--outlined"
                onClick={onClose}
                aria-label="Close expanded player"
                whileTap={{ scale: 0.9 }}
                transition={SPRING_SNAPPY}
              >
                <ChevronDown size={20} aria-hidden="true" />
              </m.button>
              <span className="exp-player__kicker">Now playing</span>
              <div className="exp-player__topbar-actions">
                <m.button
                  type="button"
                  className="icon-btn icon-btn--outlined"
                  onClick={() => void copySongLink(currentSong.id, { view: 'player' })}
                  aria-label={
                    copiedId === `${currentSong.id}:player`
                      ? 'Player link copied'
                      : `Share ${currentSong.title}`
                  }
                  title={
                    copiedId === `${currentSong.id}:player` ? 'Copied player link' : 'Share link'
                  }
                  whileTap={{ scale: 0.9 }}
                  transition={SPRING_SNAPPY}
                >
                  {copiedId === `${currentSong.id}:player` ? (
                    <Check size={16} aria-hidden="true" />
                  ) : (
                    <Share2 size={16} aria-hidden="true" />
                  )}
                </m.button>
                {currentSong.allowDownload ? (
                  <m.button
                    type="button"
                    className="icon-btn icon-btn--outlined"
                    onClick={() => downloadSong(currentSong)}
                    aria-label={`Download ${currentSong.title}`}
                    title="Download"
                    whileTap={{ scale: 0.9 }}
                    transition={SPRING_SNAPPY}
                  >
                    <Download size={16} aria-hidden="true" />
                  </m.button>
                ) : null}
                <Link
                  to={`/song/${encodeURIComponent(currentSong.id)}`}
                  className="btn btn--sm"
                  onClick={() => {
                    closingForNavigationRef.current = true
                    onClose()
                  }}
                >
                  <ExternalLink size={14} aria-hidden="true" />
                  <span>Song page</span>
                </Link>
              </div>
            </header>

            <div className={hasLyrics ? 'exp-player__grid has-lyrics' : 'exp-player__grid'}>
              <div className="exp-player__stage">
                {mobileLyricsOpen ? (
                  <div
                    className="exp-player__mobile-lyrics"
                    role="region"
                    aria-label="Lyrics"
                  >
                    <div className="exp-player__mobile-lyrics-head">
                      <span className="exp-player__queue-title">
                        <AlignLeft size={15} aria-hidden="true" />
                        <span>Lyrics</span>
                      </span>
                    </div>
                    <p className="exp-player__lyrics-text">{lyrics}</p>
                  </div>
                ) : (
                  <div className="exp-player__art-wrap" onPointerDown={handleDragZonePointerDown}>
                    <m.img
                      layoutId="active-song-cover"
                      transition={COVER_LAYOUT_TRANSITION}
                      src={currentSong.coverUrl}
                      alt={`Cover art for ${currentSong.title}`}
                      className="exp-player__art"
                      decoding="sync"
                      width={400}
                      height={400}
                    />
                  </div>
                )}

                <div className="exp-player__info">
                  <h2 className="exp-player__title" title={currentSong.title}>
                    {currentSong.title}
                  </h2>
                  <div className="exp-player__meta num">
                    {playbackError ? (
                      <div className="exp-player__error-row" role="alert">
                        <span className="exp-player__error">{playbackError}</span>
                        <button
                          type="button"
                          className="btn btn--sm"
                          onClick={retryPlayback}
                        >
                          <RotateCcw size={13} aria-hidden="true" />
                          <span>Retry</span>
                        </button>
                      </div>
                    ) : (
                      <>
                        <span className="exp-player__status">
                          <Equaliser playing={isPlaying && !isBuffering} />
                          <span className={isBuffering ? 'num' : undefined}>
                            {isBuffering
                              ? formatBufferLabel(buffer)
                              : isPlaying
                                ? 'Playing'
                                : autoplayBlocked
                                  ? 'Ready to play'
                                  : 'Paused'}
                          </span>
                        </span>
                        <span>{currentSong.audioFormat}</span>
                        <time dateTime={currentSong.uploadedAt}>
                          {formatUploadDate(currentSong.uploadedAt)}
                        </time>
                      </>
                    )}
                  </div>
                  {autoplayBlocked && !playbackError ? (
                    <m.button
                      type="button"
                      className="btn btn--primary exp-player__tap-play"
                      onClick={togglePlayPause}
                      whileTap={{ scale: 0.96 }}
                      transition={SPRING_SNAPPY}
                    >
                      <Play size={18} fill="currentColor" aria-hidden="true" />
                      <span>Tap to play</span>
                    </m.button>
                  ) : null}
                  {copyError ? (
                    <p className="field__error" role="alert">
                      {copyError}
                    </p>
                  ) : null}
                  {currentSong.description && !mobileLyricsOpen ? (
                    <p className="exp-player__description">{currentSong.description}</p>
                  ) : null}
                  {isMobile && hasLyrics ? (
                    <m.button
                      type="button"
                      className={
                        mobileLyricsOpen
                          ? 'btn btn--primary btn--sm exp-player__lyrics-toggle'
                          : 'btn btn--sm exp-player__lyrics-toggle'
                      }
                      aria-pressed={mobileLyricsOpen}
                      onClick={() => setShowMobileLyrics((prev) => !prev)}
                      whileTap={{ scale: 0.94 }}
                      transition={SPRING_SNAPPY}
                    >
                      <AlignLeft size={14} aria-hidden="true" />
                      <span>{mobileLyricsOpen ? 'Show cover' : 'Lyrics'}</span>
                    </m.button>
                  ) : null}
                </div>

                <div className="exp-player__timeline">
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
                  />
                  <div className="exp-player__times num">
                    <span>{formatDuration(currentTime)}</span>
                    <span>{formatDuration(safeDuration)}</span>
                  </div>
                </div>

                <div className="exp-player__controls">
                  <m.button
                    type="button"
                    className={
                      shuffle
                        ? 'icon-btn exp-player__mode-btn is-active'
                        : 'icon-btn exp-player__mode-btn'
                    }
                    onClick={toggleShuffle}
                    aria-label={shuffle ? 'Disable shuffle' : 'Enable shuffle'}
                    aria-pressed={shuffle}
                    title="Shuffle"
                    whileTap={{ scale: 0.9 }}
                    transition={SPRING_SNAPPY}
                  >
                    <Shuffle size={18} aria-hidden="true" />
                  </m.button>

                  <m.button
                    type="button"
                    className="icon-btn exp-player__skip-btn"
                    onClick={playPrevious}
                    aria-label="Previous song"
                    whileTap={{ scale: 0.9 }}
                    transition={SPRING_SNAPPY}
                  >
                    <SkipBack size={22} fill="currentColor" aria-hidden="true" />
                  </m.button>

                  <m.button
                    type="button"
                    className="exp-player__play-btn"
                    onClick={togglePlayPause}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    whileTap={{ scale: 0.92 }}
                    whileHover={{ scale: 1.05 }}
                    transition={SPRING_SNAPPY}
                  >
                    <PlayPauseIcon isPlaying={isPlaying} isLoading={isBuffering} size={26} />
                  </m.button>

                  <m.button
                    type="button"
                    className="icon-btn exp-player__skip-btn"
                    onClick={playNext}
                    aria-label="Next song"
                    whileTap={{ scale: 0.9 }}
                    transition={SPRING_SNAPPY}
                  >
                    <SkipForward size={22} fill="currentColor" aria-hidden="true" />
                  </m.button>

                  <m.button
                    type="button"
                    className={
                      repeatMode !== 'off'
                        ? 'icon-btn exp-player__mode-btn is-active'
                        : 'icon-btn exp-player__mode-btn'
                    }
                    onClick={cycleRepeat}
                    aria-label={repeatLabel}
                    aria-pressed={repeatMode !== 'off'}
                    title={repeatLabel}
                    whileTap={{ scale: 0.9 }}
                    transition={SPRING_SNAPPY}
                  >
                    <RepeatIcon size={18} aria-hidden="true" />
                  </m.button>
                </div>

                <div className="exp-player__volume">
                  <m.button
                    type="button"
                    className="icon-btn"
                    onClick={toggleMute}
                    aria-label={isMuted || volume === 0 ? 'Unmute volume' : 'Mute volume'}
                    whileTap={{ scale: 0.9 }}
                    transition={SPRING_SNAPPY}
                  >
                    <VolumeIcon size={18} aria-hidden="true" />
                  </m.button>
                  <input
                    type="range"
                    className="studio-range exp-player__volume-range"
                    style={volumeStyle}
                    min={0}
                    max={1}
                    step={0.01}
                    value={effectiveVolume}
                    onChange={(event) => setVolume(Number(event.target.value))}
                    aria-label="Volume"
                    aria-valuetext={`${volumePercent} percent`}
                  />
                  <span className="exp-player__volume-pct num">{volumePercent}%</span>
                </div>
              </div>

              <aside
                className="exp-player__queue"
                aria-label={!isMobile && activeDesktopTab === 'lyrics' ? 'Lyrics' : 'Up next'}
              >
                {!isMobile && hasLyrics ? (
                  <div className="exp-player__panel-tabs" role="tablist" aria-label="Track panels">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeDesktopTab === 'lyrics'}
                      className={
                        activeDesktopTab === 'lyrics'
                          ? 'exp-player__panel-tab is-active'
                          : 'exp-player__panel-tab'
                      }
                      onClick={() => setDesktopTab('lyrics')}
                    >
                      <AlignLeft size={15} aria-hidden="true" />
                      <span>Lyrics</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeDesktopTab === 'queue'}
                      className={
                        activeDesktopTab === 'queue'
                          ? 'exp-player__panel-tab is-active'
                          : 'exp-player__panel-tab'
                      }
                      onClick={() => setDesktopTab('queue')}
                    >
                      <ListMusic size={15} aria-hidden="true" />
                      <span>Up next</span>
                      <span className="exp-player__queue-count num">{upNext.length}</span>
                    </button>
                  </div>
                ) : (
                  <div className="exp-player__queue-head">
                    <span className="exp-player__queue-title">
                      <ListMusic size={16} aria-hidden="true" />
                      <span>Up next</span>
                    </span>
                    <span className="exp-player__queue-count num">
                      {upNext.length} {upNext.length === 1 ? 'track' : 'tracks'}
                    </span>
                  </div>
                )}

                {!isMobile && activeDesktopTab === 'lyrics' ? (
                  <div className="exp-player__lyrics-body" role="tabpanel" aria-label="Lyrics">
                    <p className="exp-player__lyrics-text">{lyrics}</p>
                  </div>
                ) : upNext.length === 0 ? (
                  <p className="exp-player__queue-empty">
                    No other tracks queued right now.
                  </p>
                ) : (
                  <ul className="exp-player__queue-list">
                    {upNext.map((track) => (
                      <li key={track.id}>
                        <m.button
                          type="button"
                          className="exp-player__queue-item"
                          onClick={() => playFromQueue(track.id)}
                          whileTap={{ scale: 0.985 }}
                          transition={SPRING_SNAPPY}
                        >
                          <img
                            src={track.coverUrl}
                            alt=""
                            className="exp-player__queue-cover"
                            width={42}
                            height={42}
                          />
                          <span className="exp-player__queue-meta">
                            <span className="exp-player__queue-name">{track.title}</span>
                            <span className="exp-player__queue-sub num">
                              {track.audioFormat}
                              {track.durationSeconds > 0
                                ? `  ${formatDuration(track.durationSeconds)}`
                                : ''}
                            </span>
                          </span>
                        </m.button>
                      </li>
                    ))}
                  </ul>
                )}
              </aside>
            </div>
            </div>
          </div>
        </m.div>
      ) : null}
    </AnimatePresence>
  )
}
