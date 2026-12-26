import type {
  AudioFormat,
  GetSongOptions,
  ListenSessionRecord,
  ListenStatsSummary,
  ListSongsOptions,
  Song,
  UpdateSongInput,
  UploadRequestOptions,
  UploadSongInput,
} from '../types/song.ts'
import { syncCachedSongs } from '../utils/audioCache.ts'
import { generateCoverArt } from '../utils/coverArt.ts'
import { getAudioFormat } from '../utils/format.ts'
import { compressCoverImage } from '../utils/imageCompress.ts'

interface ApiSongPayload {
  id: string
  title: string
  description: string
  hasCustomCover: boolean
  coverUrl: string | null
  audioUrl: string
  audioFormat: AudioFormat
  fileSizeBytes: number
  durationSeconds: number
  uploadedAt: string
  allowDownload: boolean
  versionNumber: number
  versionNotes: string
  hidden?: boolean
  lyrics?: string
}

interface ApiListResponse {
  songs: ApiSongPayload[]
}

export interface AdminSessionStatus {
  authenticated: boolean
  configured: boolean
}

export class AdminLoginError extends Error {
  readonly status: number
  readonly retryAfterSeconds: number

  constructor(message: string, status: number, retryAfterSeconds = 0) {
    super(message)
    this.name = 'AdminLoginError'
    this.status = status
    this.retryAfterSeconds = retryAfterSeconds
  }
}

function mapApiSong(dto: ApiSongPayload): Song {
  const coverUrl =
    dto.hasCustomCover && dto.coverUrl ? dto.coverUrl : generateCoverArt(dto.id, dto.title)

  const song: Song = {
    id: dto.id,
    title: dto.title,
    description: dto.description,
    coverUrl,
    hasCustomCover: dto.hasCustomCover,
    audioUrl: dto.audioUrl,
    audioFormat: dto.audioFormat,
    fileName: `${dto.id}.${dto.audioFormat.toLowerCase()}`,
    fileSizeBytes: dto.fileSizeBytes,
    durationSeconds: dto.durationSeconds,
    uploadedAt: dto.uploadedAt,
    hidden: dto.hidden ?? false,
    allowDownload: dto.allowDownload,
  }
  if (typeof dto.lyrics === 'string') {
    song.lyrics = dto.lyrics
  }
  return song
}

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown }
    if (typeof body.error === 'string' && body.error.trim().length > 0) {
      return body.error
    }
  } catch {
    // Ignore non-JSON error responses.
  }
  return fallback
}

function readAudioDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const audio = document.createElement('audio')
    audio.preload = 'metadata'
    const cleanup = () => {
      audio.removeEventListener('loadedmetadata', onLoaded)
      audio.removeEventListener('error', onError)
      audio.src = ''
      URL.revokeObjectURL(url)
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

function inferCoverMime(file: File): string {
  const raw = file.type.split(';')[0]?.trim().toLowerCase() ?? ''
  if (
    raw === 'image/jpeg' ||
    raw === 'image/png' ||
    raw === 'image/webp' ||
    raw === 'image/avif' ||
    raw === 'image/gif'
  ) {
    return raw
  }
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
    return 'image/jpeg'
  }
  if (lower.endsWith('.png')) {
    return 'image/png'
  }
  if (lower.endsWith('.webp')) {
    return 'image/webp'
  }
  if (lower.endsWith('.avif')) {
    return 'image/avif'
  }
  if (lower.endsWith('.gif')) {
    return 'image/gif'
  }
  return raw || 'application/octet-stream'
}

function uploadBlobWithProgress(
  url: string,
  file: File,
  contentType: string,
  signal: AbortSignal | undefined,
  onProgress: (loadedBytes: number, totalBytes: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Upload cancelled', 'AbortError'))
      return
    }
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url)
    xhr.withCredentials = true
    xhr.setRequestHeader('content-type', contentType)

    const onAbort = () => {
      xhr.abort()
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(event.loaded, event.total)
      }
    }

    xhr.onload = () => {
      signal?.removeEventListener('abort', onAbort)
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(file.size, file.size)
        resolve()
        return
      }
      let message = 'Upload failed. Try again.'
      try {
        const parsed = JSON.parse(xhr.responseText) as { error?: unknown }
        if (typeof parsed.error === 'string' && parsed.error.trim().length > 0) {
          message = parsed.error
        }
      } catch {
        // Keep generic message.
      }
      reject(new Error(message))
    }

    xhr.onerror = () => {
      signal?.removeEventListener('abort', onAbort)
      reject(new Error('Network error during upload.'))
    }

    xhr.onabort = () => {
      signal?.removeEventListener('abort', onAbort)
      reject(new DOMException('Upload cancelled', 'AbortError'))
    }

    xhr.send(file)
  })
}

export async function getAdminSession(): Promise<AdminSessionStatus> {
  const response = await fetch('/api/admin/session', {
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
  })
  if (!response.ok) {
    return { authenticated: false, configured: false }
  }
  return (await response.json()) as AdminSessionStatus
}

export async function loginAdmin(password: string): Promise<void> {
  let response: Response
  try {
    response = await fetch('/api/admin/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({ password }),
    })
  } catch {
    throw new AdminLoginError('Could not reach the server. Check your connection and try again.', 0)
  }
  if (!response.ok) {
    const retryAfter = Number(response.headers.get('retry-after') ?? '0')
    const fallback =
      response.status === 401
        ? 'Incorrect password.'
        : response.status === 429
          ? 'Too many failed attempts. Try again later.'
          : 'Server error while signing in.'
    throw new AdminLoginError(
      await readErrorMessage(response, fallback),
      response.status,
      Number.isFinite(retryAfter) && retryAfter > 0 ? Math.ceil(retryAfter) : 0,
    )
  }
}

export async function logoutAdmin(): Promise<void> {
  await fetch('/api/admin/logout', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
  })
}

async function abortPendingUpload(uploadId: string): Promise<void> {
  try {
    await fetch(`/api/admin/uploads/${encodeURIComponent(uploadId)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    })
  } catch {
    // Ignore cleanup errors.
  }
}

export const apiSongService = {
  // Note: public routes ignore any client flag; admin route requires a verified server session.
  async list(options?: ListSongsOptions): Promise<Song[]> {
    const endpoint = options?.includeHidden ? '/api/admin/songs' : '/api/songs'
    const response = await fetch(endpoint, {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    })
    if (!response.ok) {
      throw new Error(await readErrorMessage(response, 'Could not load songs.'))
    }
    const payload = (await response.json()) as ApiListResponse
    const songs = payload.songs.map(mapApiSong)
    if (!options?.includeHidden) {
      syncCachedSongs(songs)
    }
    return songs
  },

  async get(id: string, options?: GetSongOptions): Promise<Song | null> {
    const base = options?.includeHidden ? '/api/admin/songs' : '/api/songs'
    const response = await fetch(`${base}/${encodeURIComponent(id)}`, {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    })
    if (response.status === 404) {
      return null
    }
    if (!response.ok) {
      throw new Error(await readErrorMessage(response, 'Could not load song.'))
    }
    const payload = (await response.json()) as ApiSongPayload
    return mapApiSong(payload)
  },

  async upload(input: UploadSongInput, options?: UploadRequestOptions): Promise<Song> {
    const audioFormat = getAudioFormat(input.audioFile)
    const audioContentType = audioFormat === 'FLAC' ? 'audio/flac' : 'audio/wav'
    const optimizedCover = input.coverFile ? await compressCoverImage(input.coverFile) : null
    const coverContentType = optimizedCover ? inferCoverMime(optimizedCover) : null
    const durationSeconds = await readAudioDuration(input.audioFile)

    if (options?.signal?.aborted) {
      throw new DOMException('Upload cancelled', 'AbortError')
    }

    const createRes = await fetch('/api/admin/uploads', {
      method: 'POST',
      credentials: 'same-origin',
      signal: options?.signal,
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        title: input.title.trim(),
        description: input.description.trim(),
        lyrics: input.lyrics !== undefined ? input.lyrics.replace(/\r\n?/g, '\n').trim() : '',
        allowDownload: input.allowDownload ?? true,
        audioFormat,
        audioSizeBytes: input.audioFile.size,
        durationSeconds,
        coverContentType,
        coverSizeBytes: optimizedCover ? optimizedCover.size : 0,
      }),
    })
    if (!createRes.ok) {
      throw new Error(await readErrorMessage(createRes, 'Could not start upload.'))
    }
    const { uploadId } = (await createRes.json()) as { uploadId: string }

    const totalBytes = input.audioFile.size + (optimizedCover ? optimizedCover.size : 0)
    let uploadedAudio = 0
    let uploadedCover = 0
    const emitProgress = () => {
      if (totalBytes <= 0) {
        return
      }
      const pct = Math.min(99, Math.round(((uploadedAudio + uploadedCover) / totalBytes) * 100))
      options?.onProgress?.(pct)
    }

    try {
      await uploadBlobWithProgress(
        `/api/admin/uploads/${encodeURIComponent(uploadId)}/audio`,
        input.audioFile,
        audioContentType,
        options?.signal,
        (loaded) => {
          uploadedAudio = loaded
          emitProgress()
        },
      )

      if (optimizedCover && coverContentType) {
        await uploadBlobWithProgress(
          `/api/admin/uploads/${encodeURIComponent(uploadId)}/cover`,
          optimizedCover,
          coverContentType,
          options?.signal,
          (loaded) => {
            uploadedCover = loaded
            emitProgress()
          },
        )
      }

      const completeRes = await fetch(
        `/api/admin/uploads/${encodeURIComponent(uploadId)}/complete`,
        {
          method: 'POST',
          credentials: 'same-origin',
          signal: options?.signal,
          headers: { accept: 'application/json' },
        },
      )
      if (!completeRes.ok) {
        throw new Error(await readErrorMessage(completeRes, 'Could not finish upload.'))
      }
      options?.onProgress?.(100)
      return mapApiSong((await completeRes.json()) as ApiSongPayload)
    } catch (err: unknown) {
      await abortPendingUpload(uploadId)
      throw err
    }
  },

  async update(input: UpdateSongInput): Promise<Song> {
    const encodedId = encodeURIComponent(input.id)
    const response = await fetch(`/api/admin/songs/${encodedId}`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        title: input.title,
        description: input.description,
        lyrics: input.lyrics,
        hidden: input.hidden,
        allowDownload: input.allowDownload,
        removeCover: input.removeCover,
      }),
    })
    if (!response.ok) {
      throw new Error(await readErrorMessage(response, 'Could not update song.'))
    }
    let updated = mapApiSong((await response.json()) as ApiSongPayload)

    if (input.coverFile) {
      const optimizedCover = await compressCoverImage(input.coverFile)
      const coverMime = inferCoverMime(optimizedCover)
      const coverRes = await fetch(`/api/admin/songs/${encodedId}/cover`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: {
          'content-type': coverMime,
          accept: 'application/json',
        },
        body: optimizedCover,
      })
      if (!coverRes.ok) {
        throw new Error(await readErrorMessage(coverRes, 'Could not upload cover image.'))
      }
      updated = mapApiSong((await coverRes.json()) as ApiSongPayload)
    }
    return updated
  },

  async delete(id: string): Promise<void> {
    const response = await fetch(`/api/admin/songs/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    })
    if (!response.ok) {
      throw new Error(await readErrorMessage(response, 'Could not delete song.'))
    }
  },

  async getStats(): Promise<ListenStatsSummary> {
    const response = await fetch('/api/admin/stats', {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    })
    if (!response.ok) {
      throw new Error(await readErrorMessage(response, 'Could not load listen stats.'))
    }
    return (await response.json()) as ListenStatsSummary
  },

  async recordListenSession(record: ListenSessionRecord): Promise<void> {
    if (!record.countedPlay) {
      return
    }
    try {
      await fetch('/api/stats/listen', {
        method: 'POST',
        credentials: 'same-origin',
        keepalive: true,
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          songId: record.songId,
          listenerId: record.listenerId,
          playedSeconds: record.playedSeconds ?? 0,
          uniqueSeconds: record.uniqueSeconds ?? 0,
        }),
      })
    } catch {
      // Stats failures must never disrupt playback.
    }
  },
}
