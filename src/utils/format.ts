import type { AudioFormat } from '../types/song.ts'

const WAV_EXTENSIONS = ['.wav', '.wave']
const FLAC_EXTENSIONS = ['.flac']
const WAV_MIMES = new Set(['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave'])
const FLAC_MIMES = new Set(['audio/flac', 'audio/x-flac'])

const MAX_AUDIO_BYTES = 95 * 1024 * 1024
const MAX_COVER_BYTES = 5 * 1024 * 1024
export const MAX_LYRICS_LENGTH = 10_000
const ALLOWED_COVER_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
])
const DAY_MS = 24 * 60 * 60 * 1000

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '0:00'
  }
  const rounded = Math.floor(seconds)
  const hours = Math.floor(rounded / 3600)
  const mins = Math.floor((rounded % 3600) / 60)
  const secs = rounded % 60
  const paddedSecs = String(secs).padStart(2, '0')
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${paddedSecs}`
  }
  return `${mins}:${paddedSecs}`
}

export function formatUploadDate(isoDate: string): string {
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) {
    return 'Unknown date'
  }

  const now = new Date()
  const diffDays = Math.floor((now.getTime() - date.getTime()) / DAY_MS)
  if (diffDays <= 0) {
    return 'Today'
  }
  if (diffDays === 1) {
    return 'Yesterday'
  }
  if (diffDays < 7) {
    return `${diffDays} days ago`
  }

  const sameYear = date.getFullYear() === now.getFullYear()
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '0 B'
  }
  if (bytes < 1024) {
    return `${bytes} B`
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function validateSongName(value: string): string | null {
  const trimmed = value.trim()
  if (trimmed.length === 0) {
    return 'Enter a song name.'
  }
  if (trimmed.length > 120) {
    return 'Song name must be 120 characters or fewer.'
  }
  return null
}

export function normalizeLyrics(value: string): string {
  return value.replace(/\r\n?/g, '\n').trim()
}

export function validateLyrics(value: string): string | null {
  if (normalizeLyrics(value).length > MAX_LYRICS_LENGTH) {
    return 'Lyrics must be 10,000 characters or fewer.'
  }
  return null
}

function lowerExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.')
  return idx >= 0 ? fileName.slice(idx).toLowerCase() : ''
}

export function validateAudioFile(file: File | null): string | null {
  if (!file) {
    return 'Choose a WAV or FLAC audio file.'
  }
  const ext = lowerExtension(file.name)
  const mime = file.type.toLowerCase()
  const isWav = WAV_EXTENSIONS.includes(ext) || WAV_MIMES.has(mime)
  const isFlac = FLAC_EXTENSIONS.includes(ext) || FLAC_MIMES.has(mime)

  if (!isWav && !isFlac) {
    return 'Only WAV and FLAC files are supported.'
  }
  if (file.size === 0) {
    return 'The selected audio file is empty.'
  }
  if (file.size > MAX_AUDIO_BYTES) {
    return 'Audio file must be 95 MB or smaller.'
  }
  return null
}

export function getAudioFormat(file: File): AudioFormat {
  const ext = lowerExtension(file.name)
  const mime = file.type.toLowerCase()
  if (FLAC_EXTENSIONS.includes(ext) || FLAC_MIMES.has(mime)) {
    return 'FLAC'
  }
  return 'WAV'
}

export function validateCoverFile(file: File | null): string | null {
  if (!file) {
    return null
  }
  const mime = file.type.split(';')[0]?.trim().toLowerCase() ?? ''
  const lower = file.name.toLowerCase()
  const hasAllowedExt =
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.png') ||
    lower.endsWith('.webp') ||
    lower.endsWith('.avif') ||
    lower.endsWith('.gif')
  if (!ALLOWED_COVER_MIMES.has(mime) && !hasAllowedExt) {
    return 'Cover must be JPEG, PNG, WebP, AVIF, or GIF.'
  }
  if (file.size > MAX_COVER_BYTES) {
    return 'Cover image must be 5 MB or smaller.'
  }
  return null
}

export function nameFromFileName(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  const base = dot > 0 ? fileName.slice(0, dot) : fileName
  return base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
}

export function formatBufferLabel(buffer: {
  bufferedPercent: number
  loadedBytes: number
  totalBytes: number
  isCached: boolean
}): string {
  if (buffer.totalBytes > 0 && buffer.loadedBytes > 0 && !buffer.isCached) {
    const pct = Math.min(100, Math.round((buffer.loadedBytes / buffer.totalBytes) * 100))
    return `Buffering ${pct}% · ${formatFileSize(buffer.loadedBytes)} / ${formatFileSize(buffer.totalBytes)}`
  }
  if (buffer.bufferedPercent > 0 && !buffer.isCached) {
    return `Buffering ${Math.min(100, Math.round(buffer.bufferedPercent))}%`
  }
  return 'Buffering…'
}
