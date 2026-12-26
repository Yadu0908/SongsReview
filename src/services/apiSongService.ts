import type {
  AudioFormat,
  ListenSessionRecord,
  ListenStatsSummary,
  Song,
  UpdateSongInput,
  UploadRequestOptions,
  UploadSongInput,
} from '../types/song.ts'
import { generateCoverArt } from '../utils/coverArt.ts'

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
}

interface ApiListResponse {
  songs: ApiSongPayload[]
}

function mapApiSong(dto: ApiSongPayload): Song {
  const coverUrl =
    dto.hasCustomCover && dto.coverUrl ? dto.coverUrl : generateCoverArt(dto.id, dto.title)

  return {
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
    hidden: false,
    allowDownload: dto.allowDownload,
  }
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

const ADMIN_PENDING_ERROR = 'Admin write API is not available yet (Phase 2, Step 3).'

export const apiSongService = {
  // Note: intentionally ignores any client-side includeHidden flag.
  // Visibility is enforced strictly on the server.
  async list(): Promise<Song[]> {
    const response = await fetch('/api/songs', {
      headers: { accept: 'application/json' },
    })
    if (!response.ok) {
      throw new Error(await readErrorMessage(response, 'Could not load songs.'))
    }
    const payload = (await response.json()) as ApiListResponse
    return payload.songs.map(mapApiSong)
  },

  async get(id: string): Promise<Song | null> {
    const response = await fetch(`/api/songs/${encodeURIComponent(id)}`, {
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

  async upload(_input: UploadSongInput, _options?: UploadRequestOptions): Promise<Song> {
    void _input
    void _options
    throw new Error(ADMIN_PENDING_ERROR)
  },

  async update(_input: UpdateSongInput): Promise<Song> {
    void _input
    throw new Error(ADMIN_PENDING_ERROR)
  },

  async delete(_id: string): Promise<void> {
    void _id
    throw new Error(ADMIN_PENDING_ERROR)
  },

  async getStats(): Promise<ListenStatsSummary> {
    return {
      totals: {
        uniqueListeners: 0,
        totalPlays: 0,
        fullListens: 0,
        avgPercentHeard: 0,
      },
      bySongId: {},
    }
  },

  async recordListenSession(_record: ListenSessionRecord): Promise<void> {
    void _record
  },
}
