import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Song } from '../types/song.ts'
import { PlayerContext } from './playerContext.ts'

const VOLUME_STORAGE_KEY = 'srw-volume'

function readStoredVolume(): number {
  try {
    const raw = window.localStorage.getItem(VOLUME_STORAGE_KEY)
    if (!raw) {
      return 0.8
    }
    const parsed = Number.parseFloat(raw)
    if (!Number.isFinite(parsed)) {
      return 0.8
    }
    return Math.min(1, Math.max(0, parsed))
  } catch {
    return 0.8
  }
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [queue, setQueue] = useState<Song[]>([])
  const [currentSongId, setCurrentSongId] = useState<string | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolumeState] = useState<number>(() => readStoredVolume())
  const [isMuted, setIsMuted] = useState(false)
  const [playbackError, setPlaybackError] = useState<string | null>(null)

  const currentSong = useMemo(() => {
    if (!currentSongId) {
      return null
    }
    return queue.find((song) => song.id === currentSongId) ?? null
  }, [queue, currentSongId])

  const loadAndPlay = useCallback((song: Song) => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    setPlaybackError(null)
    if (audio.dataset.songId !== song.id || audio.src !== song.audioUrl) {
      audio.src = song.audioUrl
      audio.dataset.songId = song.id
      audio.currentTime = 0
      setCurrentTime(0)
      setDuration(song.durationSeconds > 0 ? song.durationSeconds : 0)
    }
    const playPromise = audio.play()
    if (playPromise !== undefined) {
      playPromise
        .then(() => {
          setIsPlaying(true)
          setPlaybackError(null)
        })
        .catch(() => {
          setIsPlaying(false)
          setPlaybackError('Could not play this audio file in your browser.')
        })
    }
  }, [])

  const playSong = useCallback(
    (song: Song, nextQueue?: Song[]) => {
      setQueue((prev) => {
        if (nextQueue && nextQueue.length > 0) {
          return nextQueue.some((item) => item.id === song.id)
            ? nextQueue
            : [song, ...nextQueue]
        }
        return prev.some((item) => item.id === song.id) ? prev : [...prev, song]
      })

      if (currentSongId === song.id && audioRef.current) {
        if (audioRef.current.paused) {
          loadAndPlay(song)
        } else {
          audioRef.current.pause()
          setIsPlaying(false)
        }
        return
      }

      setCurrentSongId(song.id)
      loadAndPlay(song)
    },
    [currentSongId, loadAndPlay],
  )

  const togglePlayPause = useCallback(() => {
    const audio = audioRef.current
    if (!audio || !currentSong) {
      return
    }
    if (audio.paused) {
      loadAndPlay(currentSong)
    } else {
      audio.pause()
      setIsPlaying(false)
    }
  }, [currentSong, loadAndPlay])

  const playPrevious = useCallback(() => {
    const audio = audioRef.current
    if (!currentSong || queue.length === 0) {
      return
    }
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0
      setCurrentTime(0)
      return
    }
    const idx = queue.findIndex((song) => song.id === currentSong.id)
    const prevIdx = idx <= 0 ? queue.length - 1 : idx - 1
    const prevSong = queue[prevIdx]
    setCurrentSongId(prevSong.id)
    loadAndPlay(prevSong)
  }, [currentSong, queue, loadAndPlay])

  const playNext = useCallback(() => {
    if (!currentSong || queue.length === 0) {
      return
    }
    const idx = queue.findIndex((song) => song.id === currentSong.id)
    const nextIdx = (idx + 1) % queue.length
    const nextSong = queue[nextIdx]
    setCurrentSongId(nextSong.id)
    loadAndPlay(nextSong)
  }, [currentSong, queue, loadAndPlay])

  const seekTo = useCallback((seconds: number) => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    const clamped = Math.max(0, Number.isFinite(seconds) ? seconds : 0)
    const target =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? Math.min(audio.duration, clamped)
        : clamped
    audio.currentTime = target
    setCurrentTime(target)
  }, [])

  const setVolume = useCallback((value: number) => {
    const clamped = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0))
    setVolumeState(clamped)
    if (clamped > 0) {
      setIsMuted(false)
    }
    try {
      window.localStorage.setItem(VOLUME_STORAGE_KEY, String(clamped))
    } catch {
      // Ignore storage errors.
    }
  }, [])

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev)
  }, [])

  const syncUpdatedSong = useCallback((updated: Song) => {
    setQueue((prev) => prev.map((song) => (song.id === updated.id ? updated : song)))
  }, [])

  const handleDeletedSong = useCallback(
    (songId: string) => {
      setQueue((prev) => prev.filter((song) => song.id !== songId))
      if (currentSongId === songId && audioRef.current) {
        audioRef.current.pause()
        audioRef.current.removeAttribute('src')
        audioRef.current.removeAttribute('data-song-id')
        audioRef.current.load()
        setCurrentSongId(null)
        setIsPlaying(false)
        setCurrentTime(0)
        setDuration(0)
        setPlaybackError(null)
      }
    },
    [currentSongId],
  )

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    audio.volume = isMuted ? 0 : volume
    audio.muted = isMuted
  }, [volume, isMuted])

  const handleTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime)
    }
  }

  const handleLoadedMetadata = () => {
    if (audioRef.current && Number.isFinite(audioRef.current.duration)) {
      setDuration(audioRef.current.duration)
    }
  }

  const handleEnded = () => {
    if (queue.length > 1) {
      playNext()
    } else {
      setIsPlaying(false)
      setCurrentTime(0)
    }
  }

  const handleAudioError = () => {
    if (currentSongId) {
      setIsPlaying(false)
      setPlaybackError('This browser could not decode the selected audio file.')
    }
  }

  const value = useMemo(
    () => ({
      queue,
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
      syncUpdatedSong,
      handleDeletedSong,
    }),
    [
      queue,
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
      syncUpdatedSong,
      handleDeletedSong,
    ],
  )

  return (
    <PlayerContext.Provider value={value}>
      {children}
      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onDurationChange={handleLoadedMetadata}
        onPause={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
        onEnded={handleEnded}
        onError={handleAudioError}
        hidden
      />
    </PlayerContext.Provider>
  )
}
