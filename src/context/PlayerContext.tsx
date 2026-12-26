import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { songKeys } from '../hooks/useSongs.ts'
import { songService } from '../services/songService.ts'
import type { Song } from '../types/song.ts'
import {
  abortOtherAudioDownloads,
  evictCachedSong,
  isAudioSwActive,
  requestCachedProgress,
  subscribeAudioCacheMessages,
  withBypassParam,
} from '../utils/audioCache.ts'
import { getAnonymousListenerId } from '../utils/listenerId.ts'
import { EMPTY_BUFFER_STATE, PlayerBufferContext, type PlayerBufferState } from './playerBufferContext.ts'
import { PlayerContext, type RepeatMode } from './playerContext.ts'
import { PlayerTimeContext } from './playerTimeContext.ts'

const VOLUME_STORAGE_KEY = 'srw-volume-v2'
const LEGACY_VOLUME_STORAGE_KEY = 'srw-volume'
const REPEAT_CYCLE: readonly RepeatMode[] = ['off', 'all', 'one']

interface ListenTracker {
  songId: string
  duration: number
  lastTime: number | null
  playedSeconds: number
  coveredBuckets: Set<number>
  countedPlay: boolean
  countedFull: boolean
  flushed: boolean
}

function createTracker(song: Song): ListenTracker {
  return {
    songId: song.id,
    duration: song.durationSeconds > 0 ? song.durationSeconds : 0,
    lastTime: null,
    playedSeconds: 0,
    coveredBuckets: new Set<number>(),
    countedPlay: false,
    countedFull: false,
    flushed: false,
  }
}

function readStoredVolume(): number {
  try {
    const rawV2 = window.localStorage.getItem(VOLUME_STORAGE_KEY)
    if (rawV2 !== null) {
      const parsed = Number.parseFloat(rawV2)
      if (Number.isFinite(parsed)) {
        return Math.min(1, Math.max(0, parsed))
      }
      return 1
    }

    // Migrate legacy volume key: treat the old default (0.8) as unset -> 100%.
    const rawLegacy = window.localStorage.getItem(LEGACY_VOLUME_STORAGE_KEY)
    if (rawLegacy !== null) {
      const parsed = Number.parseFloat(rawLegacy)
      if (Number.isFinite(parsed) && Math.abs(parsed - 0.8) > 0.001) {
        const clamped = Math.min(1, Math.max(0, parsed))
        window.localStorage.setItem(VOLUME_STORAGE_KEY, String(clamped))
        return clamped
      }
      window.localStorage.setItem(VOLUME_STORAGE_KEY, '1')
    }
    return 1
  } catch {
    return 1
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

function resolveAbsoluteUrl(src: string): string {
  try {
    return new URL(src, window.location.href).href
  } catch {
    return src
  }
}

function computeNativeBufferedPercent(audio: HTMLAudioElement): number {
  if (!Number.isFinite(audio.duration) || audio.duration <= 0 || audio.buffered.length === 0) {
    return 0
  }
  let maxEnd = 0
  for (let i = 0; i < audio.buffered.length; i += 1) {
    const end = audio.buffered.end(i)
    if (end > maxEnd) {
      maxEnd = end
    }
  }
  return Math.min(100, Math.round((maxEnd / audio.duration) * 100))
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const trackerRef = useRef<ListenTracker | null>(null)
  const retryTimerRef = useRef<number | null>(null)
  const retryCountRef = useRef(0)
  const generationRef = useRef(0)
  const currentSongIdRef = useRef<string | null>(null)
  const bufferStateRef = useRef<PlayerBufferState>(EMPTY_BUFFER_STATE)
  const suppressWaitingTimerRef = useRef<number | null>(null)
  const suppressWaitingRef = useRef(false)
  const bypassedUrlsRef = useRef<Set<string>>(new Set())
  const swFailedSongsRef = useRef<Set<string>>(new Set())
  const swFailedRef = useRef(false)
  const [queue, setQueue] = useState<Song[]>([])
  const [shuffleOrder, setShuffleOrder] = useState<string[]>([])
  const [currentSongId, setCurrentSongId] = useState<string | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [isBuffering, setIsBuffering] = useState(false)
  const [bufferState, setBufferState] = useState<PlayerBufferState>(EMPTY_BUFFER_STATE)
  const [isExpanded, setIsExpanded] = useState(false)
  const [autoplayBlocked, setAutoplayBlocked] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolumeState] = useState<number>(() => readStoredVolume())
  const [isMuted, setIsMuted] = useState(false)
  const [shuffle, setShuffle] = useState(false)
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off')
  const [playbackError, setPlaybackError] = useState<string | null>(null)

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current)
      retryTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    currentSongIdRef.current = currentSongId
  }, [currentSongId])

  useEffect(() => {
    bufferStateRef.current = bufferState
  }, [bufferState])

  const clearSuppressWaiting = useCallback(() => {
    suppressWaitingRef.current = false
    if (suppressWaitingTimerRef.current !== null) {
      window.clearTimeout(suppressWaitingTimerRef.current)
      suppressWaitingTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    return () => {
      clearRetryTimer()
      clearSuppressWaiting()
    }
  }, [clearRetryTimer, clearSuppressWaiting])

  const isTimeInsideLoadedPart = useCallback((targetSeconds: number, audio: HTMLAudioElement): boolean => {
    if (bufferStateRef.current.isCached) {
      return true
    }
    if (audio.buffered.length > 0) {
      for (let i = 0; i < audio.buffered.length; i += 1) {
        const start = audio.buffered.start(i)
        const end = audio.buffered.end(i)
        if (targetSeconds >= start && targetSeconds <= end - 0.1) {
          return true
        }
      }
    }
    if (
      Number.isFinite(audio.duration) &&
      audio.duration > 0 &&
      bufferStateRef.current.bufferedPercent > 0
    ) {
      const pct = (targetSeconds / audio.duration) * 100
      if (pct < bufferStateRef.current.bufferedPercent - 0.5) {
        return true
      }
    }
    return false
  }, [])

  const getEffectiveAudioUrl = useCallback((song: Song): string => {
    if (swFailedRef.current || bypassedUrlsRef.current.has(song.audioUrl)) {
      return withBypassParam(song.audioUrl)
    }
    return song.audioUrl
  }, [])

  const markSwBypassForSong = useCallback((song: Song): boolean => {
    if (!isAudioSwActive() || swFailedRef.current || bypassedUrlsRef.current.has(song.audioUrl)) {
      return false
    }
    bypassedUrlsRef.current.add(song.audioUrl)
    swFailedSongsRef.current.add(song.id)
    if (swFailedSongsRef.current.size >= 2) {
      swFailedRef.current = true
    }
    evictCachedSong(song.id)
    return true
  }, [])

  const flushListenSession = useCallback(() => {
    const tracker = trackerRef.current
    if (!tracker || tracker.flushed || !tracker.countedPlay || tracker.duration <= 0) {
      return
    }
    tracker.flushed = true
    const totalBuckets = Math.max(1, Math.ceil(tracker.duration))
    const percentHeard = Math.min(
      100,
      Math.round((tracker.coveredBuckets.size / totalBuckets) * 100),
    )
    void songService
      .recordListenSession({
        songId: tracker.songId,
        listenerId: getAnonymousListenerId(),
        countedPlay: true,
        countedFullListen: tracker.countedFull,
        percentHeard,
        playedSeconds: tracker.playedSeconds,
        uniqueSeconds: tracker.coveredBuckets.size,
      })
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: songKeys.stats() })
      })
      .catch(() => {
        // Stats failures must never disrupt playback.
      })
  }, [queryClient])

  useEffect(() => {
    return subscribeAudioCacheMessages((message) => {
      if (message.type === 'AUDIO_CACHE_PROGRESS') {
        if (currentSongIdRef.current !== message.songId) {
          return
        }
        const pct =
          message.totalBytes > 0
            ? Math.min(100, Math.round((message.loadedBytes / message.totalBytes) * 100))
            : message.cached
              ? 100
              : 0
        setBufferState((prev) => {
          const nextPct = Math.max(prev.bufferedPercent, pct, message.cached ? 100 : 0)
          const nextLoaded = Math.max(prev.loadedBytes, message.loadedBytes)
          const nextTotal = message.totalBytes > 0 ? message.totalBytes : prev.totalBytes
          const nextCached = prev.isCached || message.cached
          if (
            prev.bufferedPercent === nextPct &&
            prev.loadedBytes === nextLoaded &&
            prev.totalBytes === nextTotal &&
            prev.isCached === nextCached
          ) {
            return prev
          }
          return {
            bufferedPercent: nextPct,
            loadedBytes: nextLoaded,
            totalBytes: nextTotal,
            isCached: nextCached,
          }
        })
        return
      }

      if (message.reason === 'unavailable' && currentSongIdRef.current === message.songId) {
        clearRetryTimer()
        generationRef.current += 1
        flushListenSession()
        trackerRef.current = null
        const audio = audioRef.current
        if (audio) {
          audio.pause()
          audio.removeAttribute('src')
          audio.removeAttribute('data-song-id')
          audio.load()
        }
        setIsPlaying(false)
        setIsBuffering(false)
        setAutoplayBlocked(false)
        setBufferState(EMPTY_BUFFER_STATE)
        setPlaybackError('This song is no longer available.')
      }
    })
  }, [clearRetryTimer, flushListenSession])

  const openExpanded = useCallback(() => setIsExpanded(true), [])
  const closeExpanded = useCallback(() => setIsExpanded(false), [])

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

  useEffect(() => {
    const onPageHide = () => flushListenSession()
    window.addEventListener('pagehide', onPageHide)
    return () => {
      window.removeEventListener('pagehide', onPageHide)
      flushListenSession()
    }
  }, [flushListenSession])

  const attemptPlay = useCallback(
    (song: Song, generation: number, isRetry = false) => {
      const runAttempt = (retryStep: boolean) => {
        const audio = audioRef.current
        if (!audio || generation !== generationRef.current) {
          return
        }
        if (retryStep) {
          audio.src = resolveAbsoluteUrl(getEffectiveAudioUrl(song))
          audio.dataset.songId = song.id
          audio.load()
        }
        setIsBuffering(true)
        const playPromise = audio.play()
        if (playPromise === undefined) {
          setIsBuffering(false)
          return
        }
        playPromise
          .then(() => {
            if (generation !== generationRef.current) {
              return
            }
            retryCountRef.current = 0
            setIsPlaying(true)
            setIsBuffering(false)
            setPlaybackError(null)
            setAutoplayBlocked(false)
          })
          .catch((err: unknown) => {
            if (generation !== generationRef.current) {
              return
            }
            const name = err instanceof DOMException || err instanceof Error ? err.name : ''
            if (name === 'AbortError') {
              return
            }
            if (name === 'NotAllowedError') {
              setIsPlaying(false)
              setIsBuffering(false)
              setPlaybackError(null)
              setAutoplayBlocked(true)
              return
            }
            if (!retryStep && retryCountRef.current < 1) {
              retryCountRef.current += 1
              markSwBypassForSong(song)
              clearRetryTimer()
              retryTimerRef.current = window.setTimeout(() => {
                retryTimerRef.current = null
                runAttempt(true)
              }, 450)
              return
            }
            setIsPlaying(false)
            setIsBuffering(false)
            setAutoplayBlocked(false)
            setPlaybackError('Could not play this audio file in your browser.')
          })
      }

      runAttempt(isRetry)
    },
    [clearRetryTimer, getEffectiveAudioUrl, markSwBypassForSong],
  )

  const loadAndPlay = useCallback(
    (song: Song, options?: { isAutoplay?: boolean; forceReload?: boolean }) => {
      const audio = audioRef.current
      if (!audio) {
        return
      }
      clearRetryTimer()
      generationRef.current += 1
      const generation = generationRef.current
      retryCountRef.current = 0
      setPlaybackError(null)
      setAutoplayBlocked(false)

      const resolvedUrl = resolveAbsoluteUrl(getEffectiveAudioUrl(song))
      const needsSourceChange =
        Boolean(options?.forceReload) ||
        audio.dataset.songId !== song.id ||
        audio.src !== resolvedUrl

      if (needsSourceChange) {
        flushListenSession()
        clearSuppressWaiting()
        trackerRef.current = createTracker(song)
        audio.src = resolvedUrl
        audio.dataset.songId = song.id
        setBufferState(EMPTY_BUFFER_STATE)
        abortOtherAudioDownloads(song.audioUrl)
        requestCachedProgress(song.id, song.audioUrl)
        if (!options?.forceReload) {
          audio.currentTime = 0
          setCurrentTime(0)
        }
        setDuration(song.durationSeconds > 0 ? song.durationSeconds : 0)
      } else if (trackerRef.current?.flushed) {
        trackerRef.current = createTracker(song)
      }

      attemptPlay(song, generation, false)
    },
    [attemptPlay, clearRetryTimer, clearSuppressWaiting, flushListenSession, getEffectiveAudioUrl],
  )

  const retryPlayback = useCallback(() => {
    if (!currentSong) {
      return
    }
    loadAndPlay(currentSong, { forceReload: true })
  }, [currentSong, loadAndPlay])

  const prepareSongForAutoplay = useCallback(
    (song: Song, nextQueue?: Song[], options?: { openPlayer?: boolean }) => {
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
      if (options?.openPlayer) {
        setIsExpanded(true)
      }

      if (currentSongId === song.id && audioRef.current) {
        if (!audioRef.current.paused) {
          return
        }
        loadAndPlay(song, { isAutoplay: true })
        return
      }

      setCurrentSongId(song.id)
      loadAndPlay(song, { isAutoplay: true })
    },
    [currentSongId, loadAndPlay, queue],
  )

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
          clearRetryTimer()
          generationRef.current += 1
          audioRef.current.pause()
          setIsPlaying(false)
        }
        return
      }

      setCurrentSongId(song.id)
      loadAndPlay(song)
    },
    [clearRetryTimer, currentSongId, loadAndPlay, queue, shuffle],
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
      clearRetryTimer()
      generationRef.current += 1
      audio.pause()
      setIsPlaying(false)
    }
  }, [clearRetryTimer, currentSong, loadAndPlay])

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

  const seekTo = useCallback(
    (seconds: number) => {
      const audio = audioRef.current
      if (!audio) {
        return
      }
      const clamped = Math.max(0, Number.isFinite(seconds) ? seconds : 0)
      const target =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? Math.min(audio.duration, clamped)
          : clamped
      if (isTimeInsideLoadedPart(target, audio)) {
        suppressWaitingRef.current = true
        setIsBuffering(false)
        if (suppressWaitingTimerRef.current !== null) {
          window.clearTimeout(suppressWaitingTimerRef.current)
        }
        suppressWaitingTimerRef.current = window.setTimeout(() => {
          suppressWaitingRef.current = false
          suppressWaitingTimerRef.current = null
        }, 800)
      } else {
        clearSuppressWaiting()
      }
      audio.currentTime = target
      setCurrentTime(target)
      if (trackerRef.current) {
        // Clear lastTime so seek jumps never count as played time or full listens.
        trackerRef.current.lastTime = null
      }
    },
    [clearSuppressWaiting, isTimeInsideLoadedPart],
  )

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
    if (updated.hidden) {
      evictCachedSong(updated.id)
    }
    setQueue((prev) => prev.map((song) => (song.id === updated.id ? updated : song)))
  }, [])

  const handleDeletedSong = useCallback(
    (songId: string) => {
      evictCachedSong(songId)
      setQueue((prev) => prev.filter((song) => song.id !== songId))
      setShuffleOrder((prev) => prev.filter((id) => id !== songId))
      if (currentSongId === songId && audioRef.current) {
        clearRetryTimer()
        generationRef.current += 1
        flushListenSession()
        trackerRef.current = null
        audioRef.current.pause()
        audioRef.current.removeAttribute('src')
        audioRef.current.removeAttribute('data-song-id')
        audioRef.current.load()
        setCurrentSongId(null)
        setIsPlaying(false)
        setIsBuffering(false)
        setBufferState(EMPTY_BUFFER_STATE)
        setIsExpanded(false)
        setAutoplayBlocked(false)
        setCurrentTime(0)
        setDuration(0)
        setPlaybackError(null)
      }
    },
    [clearRetryTimer, currentSongId, flushListenSession],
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
    const audio = audioRef.current
    if (!audio) {
      return
    }
    const now = audio.currentTime
    setCurrentTime(now)
    if (!audio.paused && audio.readyState >= 2) {
      clearSuppressWaiting()
      setIsBuffering(false)
    }

    const tracker = trackerRef.current
    if (!tracker || audio.paused) {
      return
    }
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      tracker.duration = audio.duration
    }
    if (tracker.lastTime !== null) {
      const delta = now - tracker.lastTime
      if (delta > 0 && delta <= 1.5) {
        tracker.playedSeconds += delta
        const startBucket = Math.floor(tracker.lastTime)
        const endBucket = Math.floor(now)
        for (let b = startBucket; b <= endBucket; b += 1) {
          if (b >= 0) {
            tracker.coveredBuckets.add(b)
          }
        }
        if (tracker.duration > 0) {
          const playThreshold = Math.min(30, tracker.duration * 0.5)
          if (!tracker.countedPlay && tracker.playedSeconds >= playThreshold) {
            tracker.countedPlay = true
          }
          const totalBuckets = Math.max(1, Math.ceil(tracker.duration))
          if (!tracker.countedFull && tracker.coveredBuckets.size / totalBuckets >= 0.9) {
            tracker.countedFull = true
          }
        }
      }
    }
    tracker.lastTime = now
  }

  const handleLoadedMetadata = () => {
    if (audioRef.current && Number.isFinite(audioRef.current.duration)) {
      setDuration(audioRef.current.duration)
      if (trackerRef.current && audioRef.current.duration > 0) {
        trackerRef.current.duration = audioRef.current.duration
      }
    }
  }

  const handleEnded = () => {
    flushListenSession()
    if (repeatMode === 'one' && audioRef.current && currentSong) {
      trackerRef.current = createTracker(currentSong)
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

  const handleAudioProgress = () => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    const nativePct = computeNativeBufferedPercent(audio)
    if (nativePct <= 0) {
      return
    }
    setBufferState((prev) => {
      const nextPct = Math.max(prev.bufferedPercent, nativePct)
      if (prev.bufferedPercent === nextPct) {
        return prev
      }
      return { ...prev, bufferedPercent: nextPct }
    })
  }

  const handleAudioError = () => {
    if (!currentSong || !currentSongId) {
      return
    }
    if (retryCountRef.current < 1) {
      retryCountRef.current += 1
      markSwBypassForSong(currentSong)
      const generation = generationRef.current
      clearRetryTimer()
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null
        attemptPlay(currentSong, generation, true)
      }, 450)
      return
    }
    setIsPlaying(false)
    setIsBuffering(false)
    setAutoplayBlocked(false)
    setPlaybackError('Could not play this audio file in your browser.')
  }

  const value = useMemo(
    () => ({
      queue: orderedSongs,
      upNext,
      currentSong,
      isPlaying,
      isBuffering,
      isExpanded,
      autoplayBlocked,
      duration,
      volume,
      isMuted,
      shuffle,
      repeatMode,
      playbackError,
      openExpanded,
      closeExpanded,
      playSong,
      prepareSongForAutoplay,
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
      syncUpdatedSong,
      handleDeletedSong,
    }),
    [
      orderedSongs,
      upNext,
      currentSong,
      isPlaying,
      isBuffering,
      isExpanded,
      autoplayBlocked,
      duration,
      volume,
      isMuted,
      shuffle,
      repeatMode,
      playbackError,
      openExpanded,
      closeExpanded,
      playSong,
      prepareSongForAutoplay,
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
      syncUpdatedSong,
      handleDeletedSong,
    ],
  )

  return (
    <PlayerContext.Provider value={value}>
      <PlayerTimeContext.Provider value={currentTime}>
        <PlayerBufferContext.Provider value={bufferState}>
          {children}
        </PlayerBufferContext.Provider>
      </PlayerTimeContext.Provider>
      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={handleTimeUpdate}
        onProgress={handleAudioProgress}
        onLoadedMetadata={handleLoadedMetadata}
        onDurationChange={handleLoadedMetadata}
        onWaiting={() => {
          const audio = audioRef.current
          if (!currentSongId || !audio) {
            return
          }
          if (
            suppressWaitingRef.current ||
            audio.readyState >= 3 ||
            isTimeInsideLoadedPart(audio.currentTime, audio)
          ) {
            return
          }
          setIsBuffering(true)
        }}
        onSeeked={() => {
          clearSuppressWaiting()
          const audio = audioRef.current
          if (audio && audio.readyState >= 2) {
            setIsBuffering(false)
          }
        }}
        onCanPlay={() => {
          clearSuppressWaiting()
          setIsBuffering(false)
        }}
        onPlaying={() => {
          clearSuppressWaiting()
          setIsBuffering(false)
          setIsPlaying(true)
        }}
        onPause={() => {
          setIsBuffering(false)
          setIsPlaying(false)
        }}
        onPlay={() => setIsPlaying(true)}
        onEnded={() => {
          setIsBuffering(false)
          handleEnded()
        }}
        onError={handleAudioError}
        hidden
      />
    </PlayerContext.Provider>
  )
}
