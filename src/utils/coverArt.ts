export interface CoverGlow {
  primary: string
  secondary: string
  soft: string
}

interface CoverPalette {
  bg: string
  bgAlt: string
  accent: string
  soft: string
  ink: string
}

const PALETTES: readonly CoverPalette[] = [
  { bg: '#182132', bgAlt: '#26344c', accent: '#e0b87f', soft: '#5d7499', ink: '#f2eadc' },
  { bg: '#192a2e', bgAlt: '#244147', accent: '#8fc5bd', soft: '#4a7a7f', ink: '#e8f1ef' },
  { bg: '#261f2c', bgAlt: '#3b2e43', accent: '#d9a48c', soft: '#7d6278', ink: '#f1e7e1' },
  { bg: '#24211a', bgAlt: '#3a3225', accent: '#dfc07c', soft: '#7f7153', ink: '#f3ede0' },
  { bg: '#1b2421', bgAlt: '#2a3a33', accent: '#a4c49c', soft: '#577363', ink: '#e9f0e7' },
  { bg: '#2a1e1c', bgAlt: '#432d29', accent: '#e2a384', soft: '#875c50', ink: '#f4e8e2' },
  { bg: '#1a2030', bgAlt: '#2a3550', accent: '#9bb4da', soft: '#546b8e', ink: '#e7edf6' },
  { bg: '#222429', bgAlt: '#353942', accent: '#d4b48c', soft: '#6c727e', ink: '#eeebe4' },
]

function hashString(input: string): number {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

export function getCoverGlowFromSeed(seed: string): CoverGlow {
  const palette = PALETTES[hashString(seed) % PALETTES.length]
  return {
    primary: palette.accent,
    secondary: palette.bgAlt,
    soft: palette.soft,
  }
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

/**
 * Generates deterministic abstract sleeve artwork as an SVG data URL.
 * No real album art or external image requests are used.
 */
export function generateCoverArt(seed: string, title?: string): string {
  const hash = hashString(seed)
  const palette = PALETTES[hash % PALETTES.length]
  const motif = (hash >>> 4) % 4
  const gradId = `g${hash.toString(16).slice(0, 6)}`
  const cx = 140 + ((hash >>> 8) % 120)
  const cy = 140 + ((hash >>> 12) % 120)
  const monogram = title
    ? escapeXml(
        title
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((part) => part.charAt(0).toUpperCase())
          .join(''),
      )
    : ''

  let shapes: string
  if (motif === 0) {
    shapes = `
      <circle cx="${cx}" cy="${cy}" r="142" fill="none" stroke="${palette.soft}" stroke-width="1.5" opacity="0.55"/>
      <circle cx="${cx}" cy="${cy}" r="102" fill="none" stroke="${palette.accent}" stroke-width="2" opacity="0.72"/>
      <circle cx="${cx}" cy="${cy}" r="60" fill="${palette.accent}" opacity="0.22"/>
      <circle cx="${cx}" cy="${cy}" r="14" fill="${palette.accent}" opacity="0.9"/>
      <line x1="0" y1="312" x2="400" y2="312" stroke="${palette.soft}" stroke-width="1" opacity="0.4"/>
    `
  } else if (motif === 1) {
    shapes = `
      <path d="M-20 260 Q 110 150, 210 230 T 420 180 L 420 420 L -20 420 Z" fill="${palette.bgAlt}" opacity="0.9"/>
      <path d="M-20 300 Q 140 220, 260 280 T 420 245" fill="none" stroke="${palette.accent}" stroke-width="2.5" opacity="0.82"/>
      <circle cx="${cx}" cy="118" r="46" fill="${palette.accent}" opacity="0.86"/>
      <line x1="44" y1="44" x2="128" y2="44" stroke="${palette.soft}" stroke-width="2" opacity="0.5"/>
    `
  } else if (motif === 2) {
    shapes = `
      <rect x="48" y="48" width="304" height="304" rx="18" fill="none" stroke="${palette.soft}" stroke-width="1.5" opacity="0.45"/>
      <rect x="86" y="86" width="160" height="160" rx="12" fill="${palette.accent}" opacity="0.2"/>
      <rect x="154" y="154" width="160" height="160" rx="12" fill="none" stroke="${palette.accent}" stroke-width="2" opacity="0.78"/>
      <circle cx="200" cy="200" r="34" fill="${palette.accent}" opacity="0.85"/>
    `
  } else {
    shapes = `
      <circle cx="200" cy="200" r="144" fill="${palette.bgAlt}" opacity="0.75"/>
      <path d="M56 200 A144 144 0 0 1 344 200" fill="none" stroke="${palette.accent}" stroke-width="3" opacity="0.84"/>
      <path d="M98 200 A102 102 0 0 1 302 200" fill="none" stroke="${palette.soft}" stroke-width="2" opacity="0.65"/>
      <line x1="44" y1="200" x2="356" y2="200" stroke="${palette.ink}" stroke-width="1" opacity="0.3"/>
      <rect x="148" y="236" width="104" height="4" rx="2" fill="${palette.accent}" opacity="0.8"/>
    `
  }

  const label = monogram
    ? `<text x="36" y="366" fill="${palette.ink}" opacity="0.62" font-family="sans-serif" font-size="18" font-weight="500" letter-spacing="2">${monogram}</text>`
    : ''

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" role="img" aria-label="Generated cover art">
    <defs>
      <linearGradient id="${gradId}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${palette.bg}"/>
        <stop offset="100%" stop-color="${palette.bgAlt}"/>
      </linearGradient>
    </defs>
    <rect width="400" height="400" fill="url(#${gradId})"/>
    ${shapes}
    ${label}
  </svg>`

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
