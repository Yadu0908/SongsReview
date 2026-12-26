export type AudioFormat = 'WAV' | 'FLAC'

export interface Song {
  id: string
  title: string
  description: string
  coverUrl: string
  hasCustomCover: boolean
  audioUrl: string
  audioFormat: AudioFormat
  fileName: string
  fileSizeBytes: number
  durationSeconds: number
  uploadedAt: string
  hidden: boolean
  allowDownload: boolean
  /** Only populated on single-song detail responses, never on songs lists. */
  lyrics?: string
}

export interface ListSongsOptions {
  /**
   * Mock-only convenience flag so the UI can distinguish public vs admin views.
   * The real API must decide hidden-song visibility from the verified admin
   * session on the server, never from a client flag or query parameter.
   */
  includeHidden?: boolean
}

export interface GetSongOptions {
  /**
   * Mock-only convenience flag. The real API must enforce hidden-song access
   * strictly from the verified admin session on the server.
   */
  includeHidden?: boolean
}

export interface UploadSongInput {
  title: string
  description: string
  lyrics?: string
  audioFile: File
  coverFile: File | null
  allowDownload?: boolean
}

export interface UploadRequestOptions {
  onProgress?: (percent: number) => void
  signal?: AbortSignal
}

export interface UpdateSongInput {
  id: string
  title?: string
  description?: string
  lyrics?: string
  hidden?: boolean
  allowDownload?: boolean
  coverFile?: File | null
  removeCover?: boolean
}

export type UploadJobStatus = 'uploading' | 'success' | 'error' | 'cancelled'

export interface UploadJob {
  id: string
  title: string
  description: string
  lyrics: string
  fileName: string
  fileSizeBytes: number
  audioFile: File
  coverFile: File | null
  allowDownload: boolean
  progress: number
  status: UploadJobStatus
  error: string | null
  songId: string | null
  startedAt: number
}

export interface SongListenStats {
  songId: string
  uniqueListeners: number
  totalPlays: number
  fullListens: number
  avgPercentHeard: number
}

export interface ListenStatsSummary {
  totals: {
    uniqueListeners: number
    totalPlays: number
    fullListens: number
    avgPercentHeard: number
  }
  bySongId: Record<string, SongListenStats>
}

export interface ListenSessionRecord {
  songId: string
  listenerId: string
  countedPlay: boolean
  countedFullListen: boolean
  percentHeard: number
  playedSeconds?: number
  uniqueSeconds?: number
}
