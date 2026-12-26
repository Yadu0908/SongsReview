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
 * Set `VITE_USE_API=true` to use the Worker API for reads (`list` and `get`);
 * mock data stays default until the admin upload API exists (Phase 2, Step 3).
 *
 * Security note: `includeHidden` exists strictly for the in-memory mock so the
 * frontend can show hidden songs on /admin while keeping them off / and
 * /song/:id. The real API must decide visibility from the verified admin
 * session on the server, never from a client-supplied flag. It must also
 * enforce `allowDownload` server-side and ensure hidden songs are never
 * downloadable by non-admins. Listen stats endpoints must be admin-only.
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

const useApi = import.meta.env.VITE_USE_API === 'true'

export const songService: SongService = useApi ? apiSongService : mockSongService
