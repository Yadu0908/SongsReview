import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { SongCard } from '../components/SongCard.tsx'
import { EmptyState, ErrorState, SongsGridSkeleton } from '../components/StateViews.tsx'
import { usePlayer } from '../hooks/usePlayer.ts'
import { useSongs } from '../hooks/useSongs.ts'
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
                {section.songs.map((song) => (
                  <SongCard
                    key={song.id}
                    song={song}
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
