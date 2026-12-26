import * as m from 'motion/react-m'
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { CoverImage } from '../components/CoverImage.tsx'
import { Equaliser } from '../components/Equaliser.tsx'
import { Marquee } from '../components/Marquee.tsx'
import { PlayPauseIcon } from '../components/PlayPauseIcon.tsx'
import { RevealSection } from '../components/RevealSection.tsx'
import { SongCard } from '../components/SongCard.tsx'
import { SpinningVinyl } from '../components/SpinningVinyl.tsx'
import { EmptyState, ErrorState, SongsGridSkeleton } from '../components/StateViews.tsx'
import { usePlayer } from '../hooks/usePlayer.ts'
import { useSongs } from '../hooks/useSongs.ts'
import { formatDuration, formatUploadDate } from '../utils/format.ts'
import { groupSongsByAge } from '../utils/grouping.ts'
import { EASE_OUT_MED, SPRING_SNAPPY, VIEWPORT_ONCE } from '../utils/motionPresets.ts'

export function SongsPage() {
  const { data: songs, isLoading, isError, error, refetch } = useSongs(false)
  const { currentSong, isPlaying, isBuffering, playSong } = usePlayer()

  const sections = useMemo(() => {
    if (!songs) {
      return []
    }
    return groupSongsByAge(songs)
  }, [songs])

  const flatOrderedSongs = useMemo(
    () => sections.flatMap((section) => section.songs),
    [sections],
  )

  const latestSong = flatOrderedSongs[0] ?? null
  const isLatestCurrent = latestSong !== null && currentSong?.id === latestSong.id
  const isLatestPlaying = isLatestCurrent && isPlaying

  return (
    <section className="songs-page" aria-labelledby="songs-heading">
      <div className="songs-masthead">
        <div className="songs-masthead__text">
          <h1 id="songs-heading" className="songs-masthead__title">
            Songs
          </h1>
          <p className="page-header__subtitle">
            Shared mixes and demos ready to listen in the browser.
          </p>
        </div>
      </div>

      <Marquee
        text="TABAHI ON THE BEAT ✦"
        wrapClassName="songs-marquee-wrap"
        trackClassName="songs-marquee"
        trackInnerClassName="songs-marquee__track"
        itemClassName="songs-marquee__item"
        baseSpeedPct={1.92}
      />

      {isLoading ? <SongsGridSkeleton /> : null}

      {isError ? (
        <ErrorState
          description={
            error instanceof Error ? error.message : 'Something went wrong while fetching songs.'
          }
          onRetry={() => void refetch()}
        />
      ) : null}

      {!isLoading && !isError && sections.length === 0 ? (
        <EmptyState
          title="No songs shared yet"
          description="Upload a WAV or FLAC file from the Admin page to start sharing tracks here."
          action={
            <Link to="/admin" className="btn btn--primary">
              Go to Admin
            </Link>
          }
        />
      ) : null}

      {!isLoading && !isError && latestSong ? (
        <m.article
          className={isLatestPlaying ? 'latest-drop is-playing' : 'latest-drop'}
          aria-label={`Latest drop: ${latestSong.title}`}
          initial={{ opacity: 0, y: 12 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={VIEWPORT_ONCE}
          transition={EASE_OUT_MED}
        >
          <div className="latest-drop__content">
            <div className="latest-drop__vinyl-stage">
              <Link
                to={`/song/${encodeURIComponent(latestSong.id)}`}
                className="latest-drop__cover-link"
                aria-label={`Open ${latestSong.title}`}
              >
                <CoverImage
                  src={latestSong.coverUrl}
                  alt={`Cover art for ${latestSong.title}`}
                  className="latest-drop__cover"
                  loading="eager"
                  decoding="async"
                  fetchPriority="high"
                  width={400}
                  height={400}
                />
              </Link>
              <SpinningVinyl spinning={isLatestPlaying} className="latest-drop__vinyl">
                <img src={latestSong.coverUrl} alt="" className="latest-drop__vinyl-label" />
                <span className="latest-drop__vinyl-hole" />
              </SpinningVinyl>
            </div>

            <div className="latest-drop__info">
              <span className="latest-drop__marker">
                {isLatestPlaying ? <Equaliser playing /> : null}
                <span>Latest drop</span>
              </span>
              <h2 className="latest-drop__title" title={latestSong.title}>
                <Link
                  to={`/song/${encodeURIComponent(latestSong.id)}`}
                  className="latest-drop__title-link"
                >
                  {latestSong.title}
                </Link>
              </h2>
              {latestSong.description ? (
                <p className="latest-drop__description">{latestSong.description}</p>
              ) : null}
              <div className="latest-drop__meta num">
                <time dateTime={latestSong.uploadedAt}>
                  {formatUploadDate(latestSong.uploadedAt)}
                </time>
                <span>{latestSong.audioFormat}</span>
                {latestSong.durationSeconds > 0 ? (
                  <span>{formatDuration(latestSong.durationSeconds)}</span>
                ) : null}
              </div>
              <div className="latest-drop__actions">
                <m.button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => playSong(latestSong, flatOrderedSongs)}
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_SNAPPY}
                >
                  <PlayPauseIcon
                    isPlaying={isLatestPlaying}
                    isLoading={isLatestCurrent && isBuffering}
                    size={15}
                  />
                  <span>{isLatestPlaying ? 'Pause' : 'Play'}</span>
                </m.button>
                <Link
                  to={`/song/${encodeURIComponent(latestSong.id)}`}
                  className="btn"
                >
                  Open song
                </Link>
              </div>
            </div>
          </div>
        </m.article>
      ) : null}

      {!isLoading && !isError && sections.length > 0 ? (
        <div className="songs-sections">
          {sections.map((section) => (
            <RevealSection key={section.id}>
              <section
                className="songs-section"
                aria-labelledby={`section-${section.id}`}
              >
                <div className="songs-section__header">
                  <h2 id={`section-${section.id}`} className="songs-section__title">
                    {section.title}
                  </h2>
                  <span className="songs-section__count num">
                    {section.songs.length} {section.songs.length === 1 ? 'track' : 'tracks'}
                  </span>
                </div>

                <div className="songs-grid">
                  {section.songs.map((song, cardIndex) => (
                    <SongCard
                      key={song.id}
                      song={song}
                      index={cardIndex}
                      isCurrent={currentSong?.id === song.id}
                      isPlaying={isPlaying}
                      isBuffering={isBuffering}
                      onPlay={(selected) => playSong(selected, flatOrderedSongs)}
                    />
                  ))}
                </div>
              </section>
            </RevealSection>
          ))}
        </div>
      ) : null}
    </section>
  )
}
