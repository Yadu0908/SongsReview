import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Song } from '../types/song.ts'
import { PlayerContext, type RepeatMode } from './playerContext.ts'

const VOLUME_STORAGE_KEY = 'srw-volume'
const REPEAT_CYCLE: readonly RepeatMode[] = ['off', 'all', 'one']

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

function buildShuffleOrder(songs: Song[], firstId: string | null): string[] {
  const rest = songs.map((song) => song.id).filter((id) => id !== firstId)
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = rest[i]
    rest[i] = rest[j]
    rest[j] = tmp
  }
  return firstId ? [firstId, ...rest] : rest
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [queue, setQueue] = useState<Song[]>([])
  const [shuffleOrder, setShuffleOrder] = useState<string[]>([])
  const [currentSongId, setCurrentSongId] = useState<string | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolumeState] = useState<number>(() => readStoredVolume())
  const [isMuted, setIsMuted] = useState(false)
  const [shuffle, setShuffle] = useState(false)
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off')
  const [playbackError, setPlaybackError] = useState<string | null>(null)

  const currentSong = useMemo(() => {
    if (!currentSongId) {
      return null
    }
    return queue.find((song) => song.id === currentSongId) ?? null
  }, [queue, currentSongId])

  const orderedSongs = useMemo(() => {
    if (!shuffle || shuffleOrder.length === 0) {
      return queue
    }
    const byId = new Map(queue.map((song) => [song.id, song]))
    const ordered: Song[] = []
    for (const id of shuffleOrder) {
      const found = byId.get(id)
      if (found) {
        ordered.push(found)
        byId.delete(id)
      }
    }
    for (const remaining of byId.values()) {
      ordered.push(remaining)
    }
    return ordered
  }, [queue, shuffle, shuffleOrder])

  const upNext = useMemo(() => {
    if (!currentSong || orderedSongs.length <= 1) {
      return []
    }
    const idx = orderedSongs.findIndex((song) => song.id === currentSong.id)
    if (idx === -1) {
      return orderedSongs
    }
    const after = orderedSongs.slice(idx + 1)
    if (repeatMode === 'all') {
      return [...after, ...orderedSongs.slice(0, idx)]
    }
    return after
  }, [currentSong, orderedSongs, repeatMode])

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
      let resolvedQueue: Song[]
      if (nextQueue && nextQueue.length > 0) {
        resolvedQueue = nextQueue.some((item) => item.id === song.id)
          ? nextQueue
          : [song, ...nextQueue]
      } else {
        resolvedQueue = queue.some((item) => item.id === song.id)
          ? queue
          : [...queue, song]
      }
      setQueue(resolvedQueue)
      if (shuffle && nextQueue && nextQueue.length > 0) {
        setShuffleOrder(buildShuffleOrder(resolvedQueue, song.id))
      }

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
    [currentSongId, loadAndPlay, queue, shuffle],
  )

  const playFromQueue = useCallback(
    (songId: string) => {
      const target = queue.find((song) => song.id === songId)
      if (!target) {
        return
      }
      setCurrentSongId(target.id)
      loadAndPlay(target)
    },
    [queue, loadAndPlay],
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
    if (!currentSong || orderedSongs.length === 0) {
      return
    }
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0
      setCurrentTime(0)
      return
    }
    const idx = orderedSongs.findIndex((song) => song.id === currentSong.id)
    const prevIdx = idx <= 0 ? orderedSongs.length - 1 : idx - 1
    const prevSong = orderedSongs[prevIdx]
    setCurrentSongId(prevSong.id)
    loadAndPlay(prevSong)
  }, [currentSong, orderedSongs, loadAndPlay])

  const playNext = useCallback(() => {
    if (!currentSong || orderedSongs.length === 0) {
      return
    }
    const idx = orderedSongs.findIndex((song) => song.id === currentSong.id)
    const nextIdx = (idx + 1) % orderedSongs.length
    const nextSong = orderedSongs[nextIdx]
    setCurrentSongId(nextSong.id)
    loadAndPlay(nextSong)
  }, [currentSong, orderedSongs, loadAndPlay])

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

  const toggleShuffle = useCallback(() => {
    setShuffle((prev) => {
      const next = !prev
      if (next) {
        setShuffleOrder(buildShuffleOrder(queue, currentSongId))
      } else {
        setShuffleOrder([])
      }
      return next
    })
  }, [queue, currentSongId])

  const cycleRepeat = useCallback(() => {
    setRepeatMode((current) => {
      const idx = REPEAT_CYCLE.indexOf(current)
      return REPEAT_CYCLE[(idx + 1) % REPEAT_CYCLE.length]
    })
  }, [])

  const syncUpdatedSong = useCallback((updated: Song) => {
    setQueue((prev) => prev.map((song) => (song.id === updated.id ? updated : song)))
  }, [])

  const handleDeletedSong = useCallback(
    (songId: string) => {
      setQueue((prev) => prev.filter((song) => song.id !== songId))
      setShuffleOrder((prev) => prev.filter((id) => id !== songId))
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
    if (repeatMode === 'one' && audioRef.current && currentSong) {
      audioRef.current.currentTime = 0
      setCurrentTime(0)
      loadAndPlay(currentSong)
      return
    }
    if (!currentSong || orderedSongs.length === 0) {
      setIsPlaying(false)
      return
    }
    const idx = orderedSongs.findIndex((song) => song.id === currentSong.id)
    const isLast = idx >= orderedSongs.length - 1
    if (isLast && repeatMode === 'off') {
      setIsPlaying(false)
      setCurrentTime(0)
      return
    }
    playNext()
  }

  const handleAudioError = () => {
    if (currentSongId) {
      setIsPlaying(false)
      setPlaybackError('This browser could not decode the selected audio file.')
    }
  }

  const value = useMemo(
    () => ({
      queue: orderedSongs,
      upNext,
      currentSong,
      isPlaying,
      currentTime,
      duration,
      volume,
      isMuted,
      shuffle,
      repeatMode,
      playbackError,
      playSong,
      playFromQueue,
      togglePlayPause,
      playPrevious,
      playNext,
      seekTo,
      setVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeat,
      syncUpdatedSong,
      handleDeletedSong,
    }),
    [
      orderedSongs,
      upNext,
      currentSong,
      isPlaying,
      currentTime,
      duration,
      volume,
      isMuted,
      shuffle,
      repeatMode,
      playbackError,
      playSong,
      playFromQueue,
      togglePlayPause,
      playPrevious,
      playNext,
      seekTo,
      setVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeat,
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
