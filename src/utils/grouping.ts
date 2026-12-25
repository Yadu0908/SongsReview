import type { Song } from '../types/song.ts'

const DAY_MS = 24 * 60 * 60 * 1000

export interface SongSection {
  id: 'recent' | 'older-week' | 'older-two-weeks'
  title: string
  songs: Song[]
}

export function groupSongsByAge(songs: Song[], nowMs = Date.now()): SongSection[] {
  const recent: Song[] = []
  const olderWeek: Song[] = []
  const olderTwoWeeks: Song[] = []

  const sorted = [...songs].sort(
    (a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime(),
  )

  for (const song of sorted) {
    const uploadedMs = new Date(song.uploadedAt).getTime()
    const ageDays = (nowMs - uploadedMs) / DAY_MS
    if (ageDays < 7) {
      recent.push(song)
    } else if (ageDays <= 14) {
      olderWeek.push(song)
    } else {
      olderTwoWeeks.push(song)
    }
  }

  const all: SongSection[] = [
    { id: 'recent', title: 'Recent', songs: recent },
    { id: 'older-week', title: 'Older than a week', songs: olderWeek },
    { id: 'older-two-weeks', title: 'More than two weeks', songs: olderTwoWeeks },
  ]

  return all.filter((section) => section.songs.length > 0)
}
