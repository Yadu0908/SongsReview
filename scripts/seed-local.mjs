/**
 * Local-only seed script for Phase 2 Step 2 verification.
 * Reads B2_* credentials from .dev.vars at runtime without printing any values,
 * uploads a short generated WAV + PNG cover to the private Backblaze B2 bucket,
 * and seeds 3 test songs (including 2 versions + 1 no-download + 1 hidden)
 * into LOCAL D1 only.
 */

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'
import { AwsClient } from 'aws4fetch'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
const PROJECT_ROOT = resolve(__dirname, '..')
const DEV_VARS_PATH = join(PROJECT_ROOT, '.dev.vars')
const REQUIRED_KEYS = ['B2_ENDPOINT', 'B2_BUCKET', 'B2_KEY_ID', 'B2_APP_KEY']

function parseDevVars(content) {
  const vars = {}
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) {
      continue
    }
    const eqIndex = line.indexOf('=')
    if (eqIndex <= 0) {
      continue
    }
    const key = line.slice(0, eqIndex).trim()
    let value = line.slice(eqIndex + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    vars[key] = value
  }
  return vars
}

function loadB2Config() {
  const raw = readFileSync(DEV_VARS_PATH, 'utf8')
  const parsed = parseDevVars(raw)
  for (const key of REQUIRED_KEYS) {
    if (!parsed[key] || parsed[key].trim().length === 0) {
      throw new Error(`Missing required setting in .dev.vars: ${key}`)
    }
  }
  const rawEndpoint = parsed.B2_ENDPOINT.trim().replace(/\/+$/, '')
  const endpoint = /^https?:\/\//i.test(rawEndpoint) ? rawEndpoint : `https://${rawEndpoint}`
  let region = 'us-east-1'
  try {
    const match = /^s3\.([a-z0-9-]+)\.backblazeb2\.com$/i.exec(new URL(endpoint).hostname)
    if (match?.[1]) {
      region = match[1]
    }
  } catch {
    // Keep default region.
  }
  return {
    endpoint,
    region,
    bucket: parsed.B2_BUCKET.trim(),
    keyId: parsed.B2_KEY_ID.trim(),
    appKey: parsed.B2_APP_KEY.trim(),
  }
}

function createDemoWav(durationSeconds = 4, sampleRate = 44100) {
  const numChannels = 2
  const bitsPerSample = 16
  const numSamples = durationSeconds * sampleRate
  const dataSize = numSamples * numChannels * (bitsPerSample / 8)
  const buf = Buffer.alloc(44 + dataSize)

  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(numChannels, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * numChannels * (bitsPerSample / 8), 28)
  buf.writeUInt16LE(numChannels * (bitsPerSample / 8), 32)
  buf.writeUInt16LE(bitsPerSample, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataSize, 40)

  const freqs = [220, 277.18, 329.63, 440]
  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate
    const fadeIn = Math.min(1, t / 0.05)
    const fadeOut = Math.min(1, (durationSeconds - t) / 0.1)
    const env = fadeIn * fadeOut * 0.18
    const noteFreq = freqs[Math.min(freqs.length - 1, Math.floor(t))]
    const sample =
      Math.sin(2 * Math.PI * noteFreq * t) * 0.7 +
      Math.sin(2 * Math.PI * (noteFreq * 1.5) * t) * 0.3
    const int16 = Math.max(-32767, Math.min(32767, Math.round(sample * env * 32767)))
    const offset = 44 + i * 4
    buf.writeInt16LE(int16, offset)
    buf.writeInt16LE(int16, offset + 2)
  }

  return buf
}

function crc32(buffer) {
  let crc = 0xffffffff
  for (let i = 0; i < buffer.length; i += 1) {
    crc ^= buffer[i]
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([len, typeBuf, data, crcBuf])
}

function createDemoPng(size = 64) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 2

  const stride = 1 + size * 3
  const raw = Buffer.alloc(stride * size)
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * stride
    raw[rowStart] = 0
    for (let x = 0; x < size; x += 1) {
      const px = rowStart + 1 + x * 3
      const border = x < 8 || y < 8 || x >= size - 8 || y >= size - 8
      const accent = (x - size / 2) ** 2 + (y - size / 2) ** 2 < (size * 0.24) ** 2
      if (accent || border) {
        // Acid lime #D7FF3F
        raw[px] = 215
        raw[px + 1] = 255
        raw[px + 2] = 63
      } else {
        // Near-black #0C0C0A
        raw[px] = 12
        raw[px + 1] = 12
        raw[px + 2] = 10
      }
    }
  }

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

async function uploadToB2(client, config, key, body, contentType) {
  const encodedKey = key
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/')
  const url = `${config.endpoint}/${encodeURIComponent(config.bucket)}/${encodedKey}`
  const response = await client.fetch(url, {
    method: 'PUT',
    headers: {
      'content-type': contentType,
      'content-length': String(body.byteLength),
    },
    body,
  })
  if (!response.ok) {
    throw new Error(`B2 upload failed for ${key} with HTTP ${response.status}`)
  }
}

function sqlLiteral(value) {
  if (value === null) {
    return 'NULL'
  }
  return `'${String(value).replace(/'/g, "''")}'`
}

async function main() {
  const config = loadB2Config()
  const client = new AwsClient({
    accessKeyId: config.keyId,
    secretAccessKey: config.appKey,
    service: 's3',
    region: config.region,
  })

  const wavKey = 'seed/step2-demo-v1.wav'
  const coverKey = 'seed/step2-demo-cover.png'
  const wavBuf = createDemoWav(4, 44100)
  const pngBuf = createDemoPng(64)

  await uploadToB2(client, config, wavKey, wavBuf, 'audio/wav')
  console.log(`Uploaded ${wavKey} (${wavBuf.byteLength} bytes)`)

  await uploadToB2(client, config, coverKey, pngBuf, 'image/png')
  console.log(`Uploaded ${coverKey} (${pngBuf.byteLength} bytes)`)

  const now = new Date()
  const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString()
  const nineDaysAgo = new Date(now.getTime() - 9 * 24 * 60 * 60 * 1000).toISOString()
  const twoDaysAgo = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString()

  const sql = [
    `INSERT OR REPLACE INTO songs (id, title, description, cover_key, hidden, allow_download, created_at) VALUES (${sqlLiteral('seed-demo-open')}, ${sqlLiteral('Seed Demo Track')}, ${sqlLiteral('Local verification WAV uploaded to private Backblaze B2 (version 2 active).')}, ${sqlLiteral(coverKey)}, 0, 1, ${sqlLiteral(oneDayAgo)});`,
    `INSERT OR REPLACE INTO versions (id, song_id, version_number, audio_key, format, size_bytes, duration, notes, created_at) VALUES (${sqlLiteral('seed-demo-open-v1')}, ${sqlLiteral('seed-demo-open')}, 1, ${sqlLiteral(wavKey)}, 'WAV', ${wavBuf.byteLength}, 4, ${sqlLiteral('Initial rough export')}, ${sqlLiteral(twoDaysAgo)});`,
    `INSERT OR REPLACE INTO versions (id, song_id, version_number, audio_key, format, size_bytes, duration, notes, created_at) VALUES (${sqlLiteral('seed-demo-open-v2')}, ${sqlLiteral('seed-demo-open')}, 2, ${sqlLiteral(wavKey)}, 'WAV', ${wavBuf.byteLength}, 4, ${sqlLiteral('Latest seeded mix')}, ${sqlLiteral(oneDayAgo)});`,
    `INSERT OR REPLACE INTO songs (id, title, description, cover_key, hidden, allow_download, created_at) VALUES (${sqlLiteral('seed-demo-no-download')}, ${sqlLiteral('Seed Stream Only')}, ${sqlLiteral('Public track with allow_download turned off.')}, NULL, 0, 0, ${sqlLiteral(nineDaysAgo)});`,
    `INSERT OR REPLACE INTO versions (id, song_id, version_number, audio_key, format, size_bytes, duration, notes, created_at) VALUES (${sqlLiteral('seed-demo-no-download-v1')}, ${sqlLiteral('seed-demo-no-download')}, 1, ${sqlLiteral(wavKey)}, 'WAV', ${wavBuf.byteLength}, 4, ${sqlLiteral('Stream only')}, ${sqlLiteral(nineDaysAgo)});`,
    `INSERT OR REPLACE INTO songs (id, title, description, cover_key, hidden, allow_download, created_at) VALUES (${sqlLiteral('seed-demo-hidden')}, ${sqlLiteral('Seed Hidden Track')}, ${sqlLiteral('Must return 404 on every public endpoint.')}, ${sqlLiteral(coverKey)}, 1, 1, ${sqlLiteral(oneDayAgo)});`,
    `INSERT OR REPLACE INTO versions (id, song_id, version_number, audio_key, format, size_bytes, duration, notes, created_at) VALUES (${sqlLiteral('seed-demo-hidden-v1')}, ${sqlLiteral('seed-demo-hidden')}, 1, ${sqlLiteral(wavKey)}, 'WAV', ${wavBuf.byteLength}, 4, ${sqlLiteral('Hidden draft')}, ${sqlLiteral(oneDayAgo)});`,
  ].join('\n')

  const tempDir = mkdtempSync(join(tmpdir(), 'srw-seed-'))
  const sqlPath = join(tempDir, 'seed.sql')
  try {
    writeFileSync(sqlPath, sql, 'utf8')
    execFileSync(
      join(PROJECT_ROOT, 'node_modules', '.bin', 'wrangler'),
      ['d1', 'execute', 'DB', '--local', '--file', sqlPath],
      { cwd: PROJECT_ROOT, stdio: 'inherit' },
    )
    console.log('Seeded 3 test songs (4 versions) into local D1.')
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : 'Seed script failed')
  process.exitCode = 1
})
