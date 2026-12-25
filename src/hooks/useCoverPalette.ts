import { useEffect, useState, type CSSProperties } from 'react'
import type { Song } from '../types/song.ts'
import { getCoverGlowFromSeed, type CoverGlow } from '../utils/coverArt.ts'

const sampledCache = new Map<string, CoverGlow>()

function clampChannel(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)))
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clampChannel(n).toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

function sampleImageGlow(coverUrl: string): Promise<CoverGlow | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const size = 24
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(null)
          return
        }
        ctx.drawImage(img, 0, 0, size, size)
        const { data } = ctx.getImageData(0, 0, size, size)

        let sumR = 0
        let sumG = 0
        let sumB = 0
        let count = 0

        let peakR = 0
        let peakG = 0
        let peakB = 0
        let peakScore = -1

        for (let i = 0; i < data.length; i += 4) {
          const alpha = data[i + 3]
          if (alpha < 128) {
            continue
          }
          const r = data[i]
          const g = data[i + 1]
          const b = data[i + 2]
          sumR += r
          sumG += g
          sumB += b
          count += 1

          const max = Math.max(r, g, b)
          const min = Math.min(r, g, b)
          const chroma = max - min
          const score = chroma * 1.4 + max * 0.25
          if (score > peakScore) {
            peakScore = score
            peakR = r
            peakG = g
            peakB = b
          }
        }

        if (count === 0) {
          resolve(null)
          return
        }

        const avgR = sumR / count
        const avgG = sumG / count
        const avgB = sumB / count
        resolve({
          primary: rgbToHex(peakR, peakG, peakB),
          secondary: rgbToHex(avgR * 0.72, avgG * 0.72, avgB * 0.72),
          soft: rgbToHex(avgR, avgG, avgB),
        })
      } catch {
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    img.src = coverUrl
  })
}

export function useCoverPalette(song: Song | null | undefined): CoverGlow | null {
  const [sampled, setSampled] = useState<{ key: string; glow: CoverGlow } | null>(null)
  const needsSampling = Boolean(song?.hasCustomCover && song.coverUrl)
  const sampleKey = song && needsSampling ? `${song.id}:${song.coverUrl}` : ''

  useEffect(() => {
    if (!song || !needsSampling || sampledCache.has(sampleKey)) {
      return
    }
    let cancelled = false
    void sampleImageGlow(song.coverUrl).then((glow) => {
      if (!glow) {
        return
      }
      sampledCache.set(sampleKey, glow)
      if (!cancelled) {
        setSampled({ key: sampleKey, glow })
      }
    })
    return () => {
      cancelled = true
    }
  }, [song, needsSampling, sampleKey])

  if (!song) {
    return null
  }
  if (!needsSampling) {
    return getCoverGlowFromSeed(song.id)
  }
  const cached = sampledCache.get(sampleKey)
  if (cached) {
    return cached
  }
  if (sampled && sampled.key === sampleKey) {
    return sampled.glow
  }
  return getCoverGlowFromSeed(song.id)
}

export function glowStyle(glow: CoverGlow | null): CSSProperties | undefined {
  if (!glow) {
    return undefined
  }
  return {
    '--glow-a': glow.primary,
    '--glow-b': glow.secondary,
    '--glow-soft': glow.soft,
  } as CSSProperties
}
