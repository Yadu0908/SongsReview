import { useCallback, useEffect, useRef, useState } from 'react'

export interface SongLinkOptions {
  view?: 'player'
}

export function buildSongLink(songId: string, options?: SongLinkOptions): string {
  const base = `${window.location.origin}/song/${encodeURIComponent(songId)}`
  if (options?.view === 'player') {
    return `${base}?view=player`
  }
  return base
}

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fall through to legacy textarea copy.
    }
  }

  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    return ok
  } catch {
    return false
  }
}

export function useCopyLink() {
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [copyError, setCopyError] = useState<string | null>(null)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
    }
  }, [])

  const copySongLink = useCallback(async (songId: string, options?: SongLinkOptions) => {
    const url = buildSongLink(songId, options)
    const ok = await copyText(url)
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
    }
    if (ok) {
      setCopyError(null)
      setCopiedId(options?.view === 'player' ? `${songId}:player` : songId)
      timerRef.current = window.setTimeout(() => setCopiedId(null), 2000)
    } else {
      setCopiedId(null)
      setCopyError('Could not copy link automatically.')
      timerRef.current = window.setTimeout(() => setCopyError(null), 3000)
    }
    return ok
  }, [])

  return { copiedId, copyError, copySongLink }
}
