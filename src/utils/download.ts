import type { Song } from '../types/song.ts'

function extractExtension(song: Song): string {
  const dot = song.fileName.lastIndexOf('.')
  if (dot >= 0 && dot < song.fileName.length - 1) {
    const rawExt = song.fileName.slice(dot + 1).toLowerCase()
    if (rawExt === 'wav' || rawExt === 'wave' || rawExt === 'flac') {
      return rawExt
    }
  }
  return song.audioFormat.toLowerCase()
}

function sanitizeFileBase(title: string): string {
  const cleaned = title
    .replace(/[/\\:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/g, '')
  return cleaned || 'song'
}

export function buildDownloadFileName(song: Song): string {
  return `${sanitizeFileBase(song.title)}.${extractExtension(song)}`
}

/**
 * Triggers a browser download using the song title and original extension.
 *
 * Security note: hiding the Download button in the UI is not access control.
 * The real backend (Phase 2) must enforce `allowDownload` and reject downloads
 * for hidden songs from non-admin requests.
 */
export function downloadSong(song: Song): void {
  if (!song.allowDownload) {
    return
  }
  const isApiAudio = /^\/api\/songs\/[^/]+\/audio(?:\?.*)?$/.test(song.audioUrl)
  const link = document.createElement('a')
  link.href = isApiAudio ? `/api/songs/${encodeURIComponent(song.id)}/download` : song.audioUrl
  link.download = buildDownloadFileName(song)
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}
