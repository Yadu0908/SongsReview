import type {
  GetSongOptions,
  ListenSessionRecord,
  ListenStatsSummary,
  ListSongsOptions,
  Song,
  SongListenStats,
  UpdateSongInput,
  UploadRequestOptions,
  UploadSongInput,
} from '../types/song.ts'
import { generateCoverArt } from '../utils/coverArt.ts'
import { getAudioFormat } from '../utils/format.ts'
import { createInitialSeedSongs } from './mockSeed.ts'

const STATS_STORAGE_KEY = 'srw-listen-stats-v1'

interface StoredSongStats {
  listenerIds: string[]
  totalPlays: number
  fullListens: number
  sessionCount: number
  percentSum: number
}

type StoredStatsMap = Record<string, StoredSongStats>

function readStatsStore(): StoredStatsMap {
  try {
    const raw = window.localStorage.getItem(STATS_STORAGE_KEY)
    if (!raw) {
      return {}
    }
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    return parsed as StoredStatsMap
  } catch {
    return {}
  }
}

function writeStatsStore(store: StoredStatsMap): void {
  try {
    window.localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(store))
  } catch {
    // Ignore storage errors (private mode, quota).
  }
}

function toPublicStats(songId: string, entry: StoredSongStats): SongListenStats {
  return {
    songId,
    uniqueListeners: entry.listenerIds.length,
    totalPlays: entry.totalPlays,
    fullListens: entry.fullListens,
    avgPercentHeard:
      entry.sessionCount > 0 ? Math.round(entry.percentSum / entry.sessionCount) : 0,
  }
}

let songsStore: Song[] = createInitialSeedSongs()
const uploadedObjectUrls = new Set<string>()

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Upload cancelled', 'AbortError'))
      return
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      window.clearTimeout(timer)
      reject(new DOMException('Upload cancelled', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function createSlugId(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
  const suffix = Math.random().toString(36).slice(2, 7)
  return `${base || 'song'}-${suffix}`
}

function readAudioDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    const audio = document.createElement('audio')
    audio.preload = 'metadata'
    const cleanup = () => {
      audio.removeEventListener('loadedmetadata', onLoaded)
      audio.removeEventListener('error', onError)
      audio.src = ''
    }
    const onLoaded = () => {
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0
      cleanup()
      resolve(dur)
    }
    const onError = () => {
      cleanup()
      resolve(0)
    }
    audio.addEventListener('loadedmetadata', onLoaded, { once: true })
    audio.addEventListener('error', onError, { once: true })
    audio.src = url
  })
}

function registerObjectUrl(file: File): string {
  const url = URL.createObjectURL(file)
  uploadedObjectUrls.add(url)
  return url
}

function revokeIfOwned(url: string): void {
  if (uploadedObjectUrls.has(url)) {
    URL.revokeObjectURL(url)
    uploadedObjectUrls.delete(url)
  }
}

export const mockSongService = {
  async list(options?: ListSongsOptions): Promise<Song[]> {
    await delay(180)
    // Security note: only the mock honors `includeHidden`.
    // The real API must determine visibility from the verified admin session on the server.
    const includeHidden = options?.includeHidden ?? false
    return songsStore
      .filter((song) => includeHidden || !song.hidden)
      .map((song) => {
        const copy: Song = { ...song }
        delete copy.lyrics
        return copy
      })
  },

  async get(id: string, options?: GetSongOptions): Promise<Song | null> {
    await delay(120)
    // Security note: only the mock honors `includeHidden`.
    // The real API must enforce hidden-song access from the server session.
    const includeHidden = options?.includeHidden ?? false
    const found = songsStore.find((song) => song.id === id)
    if (!found) {
      return null
    }
    if (found.hidden && !includeHidden) {
      return null
    }
    return { ...found, lyrics: found.lyrics ?? '' }
  },

  async upload(input: UploadSongInput, options?: UploadRequestOptions): Promise<Song> {
    const steps = [8, 19, 34, 48, 62, 76, 89, 96, 100]
    for (const pct of steps) {
      await delay(260, options?.signal)
      options?.onProgress?.(pct)
    }

    if (options?.signal?.aborted) {
      throw new DOMException('Upload cancelled', 'AbortError')
    }

    const id = createSlugId(input.title)
    const audioUrl = registerObjectUrl(input.audioFile)
    const durationSeconds = await readAudioDuration(audioUrl)
    const hasCustomCover = input.coverFile !== null
    const coverUrl = input.coverFile
      ? registerObjectUrl(input.coverFile)
      : generateCoverArt(id, input.title)

    const created: Song = {
      id,
      title: input.title.trim(),
      description: input.description.trim(),
      lyrics: input.lyrics !== undefined ? input.lyrics.replace(/\r\n?/g, '\n').trim() : '',
      coverUrl,
      hasCustomCover,
      audioUrl,
      audioFormat: getAudioFormat(input.audioFile),
      fileName: input.audioFile.name,
      fileSizeBytes: input.audioFile.size,
      durationSeconds,
      uploadedAt: new Date().toISOString(),
      hidden: false,
      allowDownload: input.allowDownload ?? true,
    }

    songsStore = [created, ...songsStore]
    return { ...created }
  },

  async update(input: UpdateSongInput): Promise<Song> {
    await delay(160)
    const idx = songsStore.findIndex((song) => song.id === input.id)
    if (idx === -1) {
      throw new Error('Song not found.')
    }

    const existing = songsStore[idx]
    let nextCoverUrl = existing.coverUrl
    let nextHasCustomCover = existing.hasCustomCover

    if (input.coverFile) {
      revokeIfOwned(existing.coverUrl)
      nextCoverUrl = registerObjectUrl(input.coverFile)
      nextHasCustomCover = true
    } else if (input.removeCover) {
      revokeIfOwned(existing.coverUrl)
      nextCoverUrl = generateCoverArt(existing.id, input.title ?? existing.title)
      nextHasCustomCover = false
    } else if (input.title !== undefined && !existing.hasCustomCover) {
      nextCoverUrl = generateCoverArt(existing.id, input.title)
    }

    const updated: Song = {
      ...existing,
      title: input.title !== undefined ? input.title.trim() : existing.title,
      description:
        input.description !== undefined ? input.description.trim() : existing.description,
      lyrics:
        input.lyrics !== undefined
          ? input.lyrics.replace(/\r\n?/g, '\n').trim()
          : (existing.lyrics ?? ''),
      hidden: input.hidden !== undefined ? input.hidden : existing.hidden,
      allowDownload:
        input.allowDownload !== undefined ? input.allowDownload : existing.allowDownload,
      coverUrl: nextCoverUrl,
      hasCustomCover: nextHasCustomCover,
    }

    songsStore = songsStore.map((song, i) => (i === idx ? updated : song))
    return { ...updated }
  },

  async delete(id: string): Promise<void> {
    await delay(150)
    const existing = songsStore.find((song) => song.id === id)
    if (!existing) {
      return
    }
    revokeIfOwned(existing.audioUrl)
    revokeIfOwned(existing.coverUrl)
    songsStore = songsStore.filter((song) => song.id !== id)
    const stats = readStatsStore()
    if (id in stats) {
      delete stats[id]
      writeStatsStore(stats)
    }
  },

  async getStats(): Promise<ListenStatsSummary> {
    await delay(80)
    const store = readStatsStore()
    const bySongId: Record<string, SongListenStats> = {}
    const uniqueAll = new Set<string>()
    let totalPlays = 0
    let fullListens = 0
    let sessionCount = 0
    let percentSum = 0

    for (const [songId, entry] of Object.entries(store)) {
      bySongId[songId] = toPublicStats(songId, entry)
      for (const listenerId of entry.listenerIds) {
        uniqueAll.add(listenerId)
      }
      totalPlays += entry.totalPlays
      fullListens += entry.fullListens
      sessionCount += entry.sessionCount
      percentSum += entry.percentSum
    }

    return {
      totals: {
        uniqueListeners: uniqueAll.size,
        totalPlays,
        fullListens,
        avgPercentHeard: sessionCount > 0 ? Math.round(percentSum / sessionCount) : 0,
      },
      bySongId,
    }
  },

  async recordListenSession(record: ListenSessionRecord): Promise<void> {
    if (!record.countedPlay) {
      return
    }
    const store = readStatsStore()
    const existing: StoredSongStats = store[record.songId] ?? {
      listenerIds: [],
      totalPlays: 0,
      fullListens: 0,
      sessionCount: 0,
      percentSum: 0,
    }

    if (!existing.listenerIds.includes(record.listenerId)) {
      existing.listenerIds.push(record.listenerId)
    }
    existing.totalPlays += 1
    if (record.countedFullListen) {
      existing.fullListens += 1
    }
    const clampedPct = Math.min(100, Math.max(0, Math.round(record.percentHeard)))
    existing.sessionCount += 1
    existing.percentSum += clampedPct

    store[record.songId] = existing
    writeStatsStore(store)
  },
}
