import { useContext } from 'react'
import { PlayerBufferContext, type PlayerBufferState } from '../context/playerBufferContext.ts'
import { PlayerContext, type PlayerContextValue } from '../context/playerContext.ts'
import { PlayerTimeContext } from '../context/playerTimeContext.ts'

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext)
  if (!ctx) {
    throw new Error('usePlayer must be used within PlayerProvider')
  }
  return ctx
}

/** Subscribe separately so 4Hz audio timeupdate ticks never re-render pages or cards. */
export function usePlayerTime(): number {
  return useContext(PlayerTimeContext)
}

/** Subscribe separately so buffering/download progress never re-renders pages or cards. */
export function usePlayerBuffer(): PlayerBufferState {
  return useContext(PlayerBufferContext)
}
