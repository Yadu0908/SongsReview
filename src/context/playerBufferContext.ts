import { createContext } from 'react'

export interface PlayerBufferState {
  bufferedPercent: number
  loadedBytes: number
  totalBytes: number
  isCached: boolean
}

export const EMPTY_BUFFER_STATE: PlayerBufferState = {
  bufferedPercent: 0,
  loadedBytes: 0,
  totalBytes: 0,
  isCached: false,
}

export const PlayerBufferContext = createContext<PlayerBufferState>(EMPTY_BUFFER_STATE)
