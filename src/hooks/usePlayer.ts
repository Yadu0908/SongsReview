import { useContext } from 'react'
import { PlayerContext, type PlayerContextValue } from '../context/playerContext.ts'

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext)
  if (!ctx) {
    throw new Error('usePlayer must be used within PlayerProvider')
  }
  return ctx
}
