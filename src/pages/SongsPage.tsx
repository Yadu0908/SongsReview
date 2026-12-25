import { Pause, Play } from 'lucide-react'
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Equaliser } from '../components/Equaliser.tsx'
import { SongCard } from '../components/SongCard.tsx'
import { EmptyState, ErrorState, SongsGridSkeleton } from '../components/StateViews.tsx'
import { glowStyle, useCoverPalette } from '../hooks/useCoverPalette.ts'
import { usePlayer } from '../hooks/usePlayer.ts'
import { useSongs } from '../hooks/useSongs.ts'
import { formatDuration, formatUploadDate } from '../utils/format.ts'
import { groupSongsByAge } from '../utils/grouping.ts'

export function SongsPage() {
  const { data: songs, isLoading, isError, error, refetch } = useSongs(false)
  const { currentSong, isPlaying, playSong } = usePlayer()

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
  const latestGlow = useCoverPalette(latestSong)
  const isLatestCurrent = latestSong !== null && currentSong?.id === latestSong.id
  const isLatestPlaying = isLatestCurrent && isPlaying

  return (
    <section className="songs-page" aria-labelledby="songs-heading">
      <div className="page-header">
        <div>
          <h1 id="songs-heading">Songs</h1>
          <p className="page-header__subtitle">
            Shared mixes and demos ready to listen in the browser.
          </p>
        </div>
      </div>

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
        <section className="songs-section" aria-labelledby="latest-drop-heading">
          <div className="songs-section__header">
            <h2 id="latest-drop-heading" className="songs-section__title">
              Latest drop
            </h2>
            {isLatestPlaying ? (
              <span className="latest-drop__status">
                <Equaliser playing />
                <span>Playing</span>
              </span>
            ) : null}
          </div>

          <article
            className={isLatestPlaying ? 'latest-drop is-playing' : 'latest-drop'}
            style={glowStyle(latestGlow)}
          >
            <div className="latest-drop__backdrop" aria-hidden="true" />
            <div className="latest-drop__content">
              <Link
                to={`/song/${encodeURIComponent(latestSong.id)}`}
                className="latest-drop__cover-link"
                aria-label={`Open ${latestSong.title}`}
              >
                <img
                  src={latestSong.coverUrl}
                  alt={`Cover art for ${latestSong.title}`}
                  className="latest-drop__cover"
                  decoding="async"
                  fetchPriority="high"
                  width={400}
                  height={400}
                />
              </Link>

              <div className="latest-drop__info">
                <h3 className="latest-drop__title">
                  <Link
                    to={`/song/${encodeURIComponent(latestSong.id)}`}
                    className="latest-drop__title-link"
                  >
                    {latestSong.title}
                  </Link>
                </h3>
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
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => playSong(latestSong, flatOrderedSongs)}
                  >
                    {isLatestPlaying ? (
                      <>
                        <Pause size={15} fill="currentColor" aria-hidden="true" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play size={15} fill="currentColor" aria-hidden="true" />
                        <span>Play</span>
                      </>
                    )}
                  </button>
                  <Link
                    to={`/song/${encodeURIComponent(latestSong.id)}`}
                    className="btn"
                  >
                    Open song
                  </Link>
                </div>
              </div>
            </div>
          </article>
        </section>
      ) : null}

      {!isLoading && !isError && sections.length > 0 ? (
        <div className="songs-sections">
          {sections.map((section) => (
            <section
              key={section.id}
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
                    onPlay={(selected) => playSong(selected, flatOrderedSongs)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : null}
    </section>
  )
}
