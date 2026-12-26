import { ArrowLeft, Check, Download, Link2, Play, RotateCcw } from 'lucide-react'
import * as m from 'motion/react-m'
import { useEffect, useMemo, useRef } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { CoverImage } from '../components/CoverImage.tsx'
import { Equaliser } from '../components/Equaliser.tsx'
import { PlayPauseIcon } from '../components/PlayPauseIcon.tsx'
import { RevealSection } from '../components/RevealSection.tsx'
import { SongCard } from '../components/SongCard.tsx'
import { EmptyState, ErrorState, SongDetailSkeleton } from '../components/StateViews.tsx'
import { useCopyLink } from '../hooks/useCopyLink.ts'
import { usePlayer } from '../hooks/usePlayer.ts'
import { useSong, useSongs } from '../hooks/useSongs.ts'
import { downloadSong } from '../utils/download.ts'
import { formatDuration, formatFileSize, formatUploadDate } from '../utils/format.ts'
import { SPRING_SNAPPY } from '../utils/motionPresets.ts'

export function SongDetailPage() {
  const { id } = useParams<{ id: string }>()
  const [searchParams] = useSearchParams()
  const wantsPlayerView = searchParams.get('view') === 'player'
  const { data: song, isLoading, isError, error, refetch } = useSong(id, false)
  const { data: publicSongs } = useSongs(false)
  const {
    currentSong,
    isPlaying,
    isBuffering,
    autoplayBlocked,
    playbackError,
    playSong,
    prepareSongForAutoplay,
    retryPlayback,
  } = usePlayer()
  const { copiedId, copyError, copySongLink } = useCopyLink()
  const autoplayedKeyRef = useRef<string | null>(null)

  const orderedQueue = useMemo(() => {
    if (!publicSongs) {
      return []
    }
    return [...publicSongs].sort(
      (a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime(),
    )
  }, [publicSongs])

  useEffect(() => {
    if (!song) {
      return
    }
    if (autoplayedKeyRef.current === song.id) {
      return
    }
    autoplayedKeyRef.current = song.id
    prepareSongForAutoplay(song, orderedQueue, { openPlayer: wantsPlayerView })
  }, [orderedQueue, prepareSongForAutoplay, song, wantsPlayerView])

  const moreSongs = useMemo(() => {
    if (!song) {
      return []
    }
    return orderedQueue.filter((item) => item.id !== song.id)
  }, [orderedQueue, song])

  const isCopied = song !== null && song !== undefined && copiedId === song.id
  const isCurrentSong = song !== null && song !== undefined && currentSong?.id === song.id
  const showPause = isCurrentSong && isPlaying
  const lyrics = song?.lyrics?.trim() ?? ''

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
        <>
          <div className={showPause ? 'detail-hero is-playing' : 'detail-hero'}>
            <div className="detail-layout">
              <div className="detail-cover-wrap">
                <CoverImage
                  src={song.coverUrl}
                  alt={`Cover art for ${song.title}`}
                  className="detail-cover"
                  loading="eager"
                  decoding="async"
                  fetchPriority="high"
                  width={400}
                  height={400}
                />
              </div>

              <div className="detail-info">
                <h1 className="detail-title" title={song.title}>
                  {song.title}
                </h1>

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
                  {isCurrentSong ? (
                    <div className="detail-meta__item detail-meta__playing">
                      <dt className="visually-hidden">Playback status</dt>
                      <dd className="detail-meta__status">
                        <Equaliser playing={showPause} />
                        <span>{showPause ? 'Playing' : 'Paused'}</span>
                      </dd>
                    </div>
                  ) : null}
                </dl>

                <div className="detail-actions">
                  {isCurrentSong && autoplayBlocked && !playbackError ? (
                    <m.button
                      type="button"
                      className="btn btn--primary detail-tap-play"
                      onClick={() => playSong(song, orderedQueue)}
                      whileTap={{ scale: 0.96 }}
                      transition={SPRING_SNAPPY}
                    >
                      <Play size={18} fill="currentColor" aria-hidden="true" />
                      <span>Tap to play</span>
                    </m.button>
                  ) : (
                    <m.button
                      type="button"
                      className="btn btn--primary detail-play-btn"
                      onClick={() => playSong(song, orderedQueue)}
                      whileTap={{ scale: 0.96 }}
                      transition={SPRING_SNAPPY}
                    >
                      <PlayPauseIcon
                        isPlaying={showPause}
                        isLoading={isCurrentSong && isBuffering}
                        size={16}
                      />
                      <span>{showPause ? 'Pause' : 'Play'}</span>
                    </m.button>
                  )}
                  <m.button
                    type="button"
                    className="btn"
                    onClick={() => void copySongLink(song.id)}
                    whileTap={{ scale: 0.96 }}
                    transition={SPRING_SNAPPY}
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
                  </m.button>
                  {song.allowDownload ? (
                    <m.button
                      type="button"
                      className="btn"
                      onClick={() => downloadSong(song)}
                      whileTap={{ scale: 0.96 }}
                      transition={SPRING_SNAPPY}
                    >
                      <Download size={16} aria-hidden="true" />
                      <span>Download</span>
                    </m.button>
                  ) : null}
                </div>

                {isCurrentSong && playbackError ? (
                  <div className="detail-playback-error" role="alert">
                    <span className="field__error">{playbackError}</span>
                    <button type="button" className="btn btn--sm" onClick={retryPlayback}>
                      <RotateCcw size={13} aria-hidden="true" />
                      <span>Retry</span>
                    </button>
                  </div>
                ) : null}

                {song.description ? (
                  <p className="detail-description">{song.description}</p>
                ) : (
                  <p className="detail-description detail-description--empty">
                    No notes added for this track yet.
                  </p>
                )}

                {copyError ? (
                  <p className="field__error" role="alert">
                    {copyError}
                  </p>
                ) : null}
              </div>
            </div>
          </div>

          {lyrics.length > 0 ? (
            <RevealSection>
              <section className="detail-lyrics" aria-labelledby="song-lyrics-heading">
                <div className="detail-lyrics__head">
                  <h2 id="song-lyrics-heading" className="detail-lyrics__title">
                    Lyrics
                  </h2>
                </div>
                <p className="detail-lyrics__text">{lyrics}</p>
              </section>
            </RevealSection>
          ) : null}

          {moreSongs.length > 0 ? (
            <RevealSection>
              <section className="songs-section" aria-labelledby="more-songs-heading">
                <div className="songs-section__header">
                  <h2 id="more-songs-heading" className="songs-section__title">
                    More songs
                  </h2>
                  <span className="songs-section__count num">
                    {moreSongs.length} {moreSongs.length === 1 ? 'track' : 'tracks'}
                  </span>
                </div>
                <div className="songs-grid">
                  {moreSongs.map((item, idx) => (
                    <SongCard
                      key={item.id}
                      song={item}
                      index={idx}
                      isCurrent={currentSong?.id === item.id}
                      isPlaying={isPlaying}
                      isBuffering={isBuffering}
                      onPlay={(selected) => playSong(selected, orderedQueue)}
                    />
                  ))}
                </div>
              </section>
            </RevealSection>
          ) : null}
        </>
      ) : null}
    </section>
  )
}
