import { createContext } from 'react'
import type { Song } from '../types/song.ts'

export type RepeatMode = 'off' | 'all' | 'one'

export interface PlayerContextValue {
  queue: Song[]
  upNext: Song[]
  currentSong: Song | null
  isPlaying: boolean
  isBuffering: boolean
  isExpanded: boolean
  autoplayBlocked: boolean
  duration: number
  volume: number
  isMuted: boolean
  shuffle: boolean
  repeatMode: RepeatMode
  playbackError: string | null
  openExpanded: () => void
  closeExpanded: () => void
  playSong: (song: Song, nextQueue?: Song[]) => void
  prepareSongForAutoplay: (song: Song, nextQueue?: Song[], options?: { openPlayer?: boolean }) => void
  retryPlayback: () => void
  playFromQueue: (songId: string) => void
  togglePlayPause: () => void
  playPrevious: () => void
  playNext: () => void
  seekTo: (seconds: number) => void
  setVolume: (value: number) => void
  toggleMute: () => void
  toggleShuffle: () => void
  cycleRepeat: () => void
  syncUpdatedSong: (song: Song) => void
  handleDeletedSong: (songId: string) => void
}

export const PlayerContext = createContext<PlayerContextValue | null>(null)
