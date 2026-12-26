import { createContext } from 'react'
import type { Song } from '../types/song.ts'

export type RepeatMode = 'off' | 'all' | 'one'

export interface PlayerContextValue {
  queue: Song[]
  upNext: Song[]
  currentSong: Song | null
  isPlaying: boolean
  currentTime: number
  duration: number
  volume: number
  isMuted: boolean
  shuffle: boolean
  repeatMode: RepeatMode
  playbackError: string | null
  playSong: (song: Song, nextQueue?: Song[]) => void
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
