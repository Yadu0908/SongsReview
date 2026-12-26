import type {
  GetSongOptions,
  ListenSessionRecord,
  ListenStatsSummary,
  ListSongsOptions,
  Song,
  UpdateSongInput,
  UploadRequestOptions,
  UploadSongInput,
} from '../types/song.ts'
import { apiSongService } from './apiSongService.ts'
import { mockSongService } from './mockSongService.ts'

/**
 * Single typed data-access boundary for songs.
 * Uses the Cloudflare Worker API by default; set `VITE_USE_MOCK=true` to use
 * the in-memory mock service for offline UI previews.
 *
 * Security note: `includeHidden` only switches which endpoint the client calls
 * (`/api/admin/songs` vs `/api/songs`). The Worker strictly requires a verified
 * admin session and valid Origin on `/api/admin/*`, enforces `allowDownload`
 * server-side, and never returns hidden songs on public routes.
 */
export interface SongService {
  list(options?: ListSongsOptions): Promise<Song[]>
  get(id: string, options?: GetSongOptions): Promise<Song | null>
  upload(input: UploadSongInput, options?: UploadRequestOptions): Promise<Song>
  update(input: UpdateSongInput): Promise<Song>
  delete(id: string): Promise<void>
  getStats(): Promise<ListenStatsSummary>
  recordListenSession(record: ListenSessionRecord): Promise<void>
}

export const isMockMode = import.meta.env.VITE_USE_MOCK === 'true'

export const songService: SongService = isMockMode ? mockSongService : apiSongService
