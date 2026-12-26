import type {
  GetSongOptions,
  ListSongsOptions,
  Song,
  UpdateSongInput,
  UploadRequestOptions,
  UploadSongInput,
} from '../types/song.ts'
import { generateCoverArt } from '../utils/coverArt.ts'
import { getAudioFormat } from '../utils/format.ts'
import { createInitialSeedSongs } from './mockSeed.ts'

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
      .map((song) => ({ ...song }))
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
    return { ...found }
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
  },
}
