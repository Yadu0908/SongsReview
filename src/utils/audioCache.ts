export interface AudioCacheProgressMessage {
  type: 'AUDIO_CACHE_PROGRESS'
  url: string
  songId: string
  loadedBytes: number
  totalBytes: number
  cached: boolean
}

export interface AudioCacheEvictedMessage {
  type: 'AUDIO_CACHE_EVICTED'
  songId: string
  url: string
  reason: 'unavailable' | 'replaced'
}

export type AudioCacheMessage = AudioCacheProgressMessage | AudioCacheEvictedMessage

const AUDIO_CACHE_NAME = 'srw-audio-v1'
const META_CACHE_NAME = 'srw-audio-meta-v1'
const SW_URL = '/sw.js'

const isSwDisabledByConfig = import.meta.env.VITE_DISABLE_AUDIO_SW === 'true'

function canUseAudioServiceWorker(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'caches' in window &&
    window.isSecureContext
  )
}

export function isAudioSwActive(): boolean {
  return !isSwDisabledByConfig && canUseAudioServiceWorker() && navigator.serviceWorker.controller !== null
}

/** Appends __nosw=1 so the service worker skips interception and streams straight from the server. */
export function withBypassParam(audioUrl: string): string {
  if (!audioUrl.startsWith('/api/songs/') && !audioUrl.includes('/api/songs/')) {
    return audioUrl
  }
  try {
    const parsed = new URL(audioUrl, window.location.origin)
    parsed.searchParams.set('__nosw', '1')
    return parsed.origin === window.location.origin
      ? `${parsed.pathname}${parsed.search}`
      : parsed.toString()
  } catch {
    const sep = audioUrl.includes('?') ? '&' : '?'
    return `${audioUrl}${sep}__nosw=1`
  }
}

export async function clearAudioCacheStorage(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) {
    return
  }
  try {
    await Promise.all([caches.delete(AUDIO_CACHE_NAME), caches.delete(META_CACHE_NAME)])
  } catch {
    // Ignore cache API failures.
  }
  try {
    if ('indexedDB' in window) {
      window.indexedDB.deleteDatabase('srw-audio-chunks-v1')
    }
  } catch {
    // Ignore IndexedDB cleanup failures.
  }
}

/**
 * Registers the audio-only service worker safely in secure contexts.
 * When VITE_DISABLE_AUDIO_SW=true, unregisters any existing worker and clears its caches.
 */
export async function initAudioCacheServiceWorker(): Promise<void> {
  if (!canUseAudioServiceWorker()) {
    return
  }
  try {
    if (isSwDisabledByConfig) {
      const registrations = await navigator.serviceWorker.getRegistrations()
      await Promise.all(
        registrations
          .filter((reg) => reg.active?.scriptURL.endsWith(SW_URL) || reg.installing?.scriptURL.endsWith(SW_URL) || reg.waiting?.scriptURL.endsWith(SW_URL))
          .map((reg) => reg.unregister()),
      )
      await clearAudioCacheStorage()
      return
    }
    await navigator.serviceWorker.register(SW_URL, { scope: '/' })
  } catch {
    // Caching is best-effort; streaming keeps working without the service worker.
  }
}

function postToSw(message: Record<string, unknown>): void {
  if (!isAudioSwActive()) {
    return
  }
  try {
    navigator.serviceWorker.controller?.postMessage(message)
  } catch {
    // Ignore messaging errors.
  }
}

export function evictCachedSong(songId: string): void {
  postToSw({ type: 'CACHE_DELETE_SONG', songId })
}

export function syncCachedSongs(songs: ReadonlyArray<{ id: string; audioUrl: string }>): void {
  postToSw({
    type: 'CACHE_SYNC_SONGS',
    songs: songs.map((song) => ({ id: song.id, audioUrl: song.audioUrl })),
  })
}

export function requestCachedProgress(songId: string, audioUrl: string): void {
  postToSw({ type: 'CACHE_GET_PROGRESS', songId, url: audioUrl })
}

export function abortOtherAudioDownloads(activeAudioUrl: string): void {
  postToSw({ type: 'CACHE_ABORT_OTHERS', url: activeAudioUrl })
}

export function subscribeAudioCacheMessages(
  onMessage: (message: AudioCacheMessage) => void,
): () => void {
  if (!canUseAudioServiceWorker()) {
    return () => {}
  }
  const handler = (event: MessageEvent<unknown>) => {
    const data = event.data
    if (!data || typeof data !== 'object') {
      return
    }
    const candidate = data as Partial<AudioCacheMessage>
    if (
      candidate.type === 'AUDIO_CACHE_PROGRESS' &&
      typeof candidate.url === 'string' &&
      typeof candidate.songId === 'string' &&
      typeof candidate.loadedBytes === 'number' &&
      typeof candidate.totalBytes === 'number' &&
      typeof candidate.cached === 'boolean'
    ) {
      onMessage(candidate as AudioCacheProgressMessage)
    } else if (
      candidate.type === 'AUDIO_CACHE_EVICTED' &&
      typeof candidate.songId === 'string' &&
      typeof candidate.url === 'string' &&
      (candidate.reason === 'unavailable' || candidate.reason === 'replaced')
    ) {
      onMessage(candidate as AudioCacheEvictedMessage)
    }
  }
  navigator.serviceWorker.addEventListener('message', handler)
  return () => navigator.serviceWorker.removeEventListener('message', handler)
}
