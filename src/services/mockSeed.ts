import type { Song } from '../types/song.ts'
import { generateCoverArt } from '../utils/coverArt.ts'

const DAY_MS = 24 * 60 * 60 * 1000

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * DAY_MS).toISOString()
}

function writeAscii(view: DataView, offset: number, value: string): void {
  for (let i = 0; i < value.length; i += 1) {
    view.setUint8(offset + i, value.charCodeAt(i))
  }
}

/**
 * Builds a short, gentle in-memory WAV tone so seeded demo tracks can play,
 * pause, and seek locally without relying on external audio URLs.
 */
function createSeedWavUrl(baseFreq: number, durationSeconds = 12): string {
  const sampleRate = 22050
  const frameCount = Math.floor(sampleRate * durationSeconds)
  const dataSize = frameCount * 2
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)

  writeAscii(view, 0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeAscii(view, 8, 'WAVE')
  writeAscii(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeAscii(view, 36, 'data')
  view.setUint32(40, dataSize, true)

  const fadeFrames = sampleRate * 0.6
  for (let i = 0; i < frameCount; i += 1) {
    const t = i / sampleRate
    const fadeIn = Math.min(1, i / fadeFrames)
    const fadeOut = Math.min(1, (frameCount - 1 - i) / fadeFrames)
    const swell = 0.72 + 0.28 * Math.sin(2 * Math.PI * 0.18 * t)
    const env = fadeIn * fadeOut * swell
    const wave =
      0.5 * Math.sin(2 * Math.PI * baseFreq * t) +
      0.28 * Math.sin(2 * Math.PI * baseFreq * 1.25 * t) +
      0.22 * Math.sin(2 * Math.PI * baseFreq * 1.5 * t)
    const sample = Math.max(-1, Math.min(1, wave * env * 0.16))
    view.setInt16(44 + i * 2, sample * 0x7fff, true)
  }

  const blob = new Blob([buffer], { type: 'audio/wav' })
  return URL.createObjectURL(blob)
}

interface SeedSpec {
  id: string
  title: string
  description: string
  audioFormat: 'WAV' | 'FLAC'
  fileName: string
  fileSizeBytes: number
  durationSeconds: number
  daysAgo: number
  hidden: boolean
  freq: number
}

const SEED_SPECS: readonly SeedSpec[] = [
  {
    id: 'midnight-harbor',
    title: 'Midnight Harbor',
    description: 'Rough master take after lifting the low-mid mud on the snare bus and easing the limiter.',
    audioFormat: 'FLAC',
    fileName: 'midnight-harbor-mix3.flac',
    fileSizeBytes: 28_400_000,
    durationSeconds: 14,
    daysAgo: 1,
    hidden: false,
    freq: 220,
  },
  {
    id: 'paper-lantern-sketch',
    title: 'Paper Lantern Sketch',
    description: 'Acoustic vocal memo with a room mic blended in at -14 dB. Let me know if the chorus sits too dry.',
    audioFormat: 'WAV',
    fileName: 'paper-lantern-sketch.wav',
    fileSizeBytes: 34_200_000,
    durationSeconds: 12,
    daysAgo: 3,
    hidden: false,
    freq: 261.63,
  },
  {
    id: 'rain-on-tin',
    title: 'Rain on Tin',
    description: 'Ambient synth bed layered under upright felt piano. Looking for notes on the fade-out.',
    audioFormat: 'FLAC',
    fileName: 'rain-on-tin.flac',
    fileSizeBytes: 22_900_000,
    durationSeconds: 16,
    daysAgo: 5,
    hidden: false,
    freq: 196,
  },
  {
    id: 'late-train-home',
    title: 'Late Train Home',
    description: 'Second pass with tightened bass transients and a wider electric piano spread.',
    audioFormat: 'FLAC',
    fileName: 'late-train-home-v2.flac',
    fileSizeBytes: 31_100_000,
    durationSeconds: 14,
    daysAgo: 8,
    hidden: false,
    freq: 246.94,
  },
  {
    id: 'copper-sky',
    title: 'Copper Sky',
    description: 'Guitar double-track test before committing to final vocal comping.',
    audioFormat: 'WAV',
    fileName: 'copper-sky-demo.wav',
    fileSizeBytes: 41_800_000,
    durationSeconds: 12,
    daysAgo: 12,
    hidden: false,
    freq: 293.66,
  },
  {
    id: 'harbor-fog-interlude',
    title: 'Harbor Fog Interlude',
    description: 'Short instrumental transition piece intended between tracks two and three.',
    audioFormat: 'FLAC',
    fileName: 'harbor-fog-interlude.flac',
    fileSizeBytes: 16_500_000,
    durationSeconds: 10,
    daysAgo: 19,
    hidden: false,
    freq: 174.61,
  },
  {
    id: 'static-postcard',
    title: 'Static Postcard',
    description: 'Early tape-loop experiment archived here for reference before re-recording.',
    audioFormat: 'WAV',
    fileName: 'static-postcard-rough.wav',
    fileSizeBytes: 26_700_000,
    durationSeconds: 12,
    daysAgo: 28,
    hidden: false,
    freq: 207.65,
  },
  {
    id: 'hidden-bridge-idea',
    title: 'Bridge Idea (Hidden Draft)',
    description: 'Kept hidden from the Songs page while testing an alternate chord voicing.',
    audioFormat: 'WAV',
    fileName: 'bridge-idea-draft.wav',
    fileSizeBytes: 19_300_000,
    durationSeconds: 11,
    daysAgo: 2,
    hidden: true,
    freq: 233.08,
  },
]

let cachedSeed: Song[] | null = null

export function createInitialSeedSongs(): Song[] {
  if (cachedSeed) {
    return cachedSeed.map((song) => ({ ...song }))
  }
  cachedSeed = SEED_SPECS.map((spec) => ({
    id: spec.id,
    title: spec.title,
    description: spec.description,
    coverUrl: generateCoverArt(spec.id, spec.title),
    hasCustomCover: false,
    audioUrl: createSeedWavUrl(spec.freq, spec.durationSeconds),
    audioFormat: spec.audioFormat,
    fileName: spec.fileName,
    fileSizeBytes: spec.fileSizeBytes,
    durationSeconds: spec.durationSeconds,
    uploadedAt: daysAgoIso(spec.daysAgo),
    hidden: spec.hidden,
    allowDownload: true,
  }))
  return cachedSeed.map((song) => ({ ...song }))
}
