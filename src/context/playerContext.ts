import { createContext } from 'react'
import type { Song } from '../types/song.ts'

export interface PlayerContextValue {
  queue: Song[]
  currentSong: Song | null
  isPlaying: boolean
  currentTime: number
  duration: number
  volume: number
  isMuted: boolean
  playbackError: string | null
  playSong: (song: Song, nextQueue?: Song[]) => void
  togglePlayPause: () => void
  playPrevious: () => void
  playNext: () => void
  seekTo: (seconds: number) => void
  setVolume: (value: number) => void
  toggleMute: () => void
  syncUpdatedSong: (song: Song) => void
  handleDeletedSong: (songId: string) => void
}

export const PlayerContext = createContext<PlayerContextValue | null>(null)
