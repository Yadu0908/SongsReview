import { fetchB2Object, hasB2Credentials } from './b2.ts'

type AudioFormat = 'WAV' | 'FLAC'

interface SongRow {
  id: string
  title: string
  description: string
  cover_key: string | null
  allow_download: number
  created_at: string
  version_number: number
  audio_key: string
  format: AudioFormat
  size_bytes: number
  duration: number
  notes: string
}

interface PublicSongResponse {
  id: string
  title: string
  description: string
  hasCustomCover: boolean
  coverUrl: string | null
  audioUrl: string
  audioFormat: AudioFormat
  fileSizeBytes: number
  durationSeconds: number
  uploadedAt: string
  allowDownload: boolean
  versionNumber: number
  versionNotes: string
}

interface HealthPayload {
  ok: boolean
  d1: boolean
  storage: boolean
}

const PUBLIC_SONG_SELECT = `
  SELECT
    s.id,
    s.title,
    s.description,
    s.cover_key,
    s.allow_download,
    s.created_at,
    v.version_number,
    v.audio_key,
    v.format,
    v.size_bytes,
    v.duration,
    v.notes
  FROM songs s
  INNER JOIN versions v
    ON v.song_id = s.id
   AND v.version_number = (
     SELECT MAX(v2.version_number)
     FROM versions v2
     WHERE v2.song_id = s.id
   )
`

const ALLOWED_COVER_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
])

function jsonResponse(payload: unknown, status: number, cacheControl = 'no-store'): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': cacheControl,
      'x-content-type-options': 'nosniff',
    },
  })
}

function toPublicSong(row: SongRow): PublicSongResponse {
  const encodedId = encodeURIComponent(row.id)
  const hasCustomCover = typeof row.cover_key === 'string' && row.cover_key.trim().length > 0

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    hasCustomCover,
    coverUrl: hasCustomCover ? `/api/songs/${encodedId}/cover` : null,
    audioUrl: `/api/songs/${encodedId}/audio`,
    audioFormat: row.format,
    fileSizeBytes: row.size_bytes,
    durationSeconds: row.duration,
    uploadedAt: row.created_at,
    allowDownload: row.allow_download === 1,
    versionNumber: row.version_number,
    versionNotes: row.notes,
  }
}

function getAudioContentType(format: AudioFormat): string {
  return format === 'FLAC' ? 'audio/flac' : 'audio/wav'
}

function getCoverContentType(key: string, upstreamType: string | null): string {
  const cleanUpstream = upstreamType?.split(';')[0]?.trim().toLowerCase() ?? ''
  if (ALLOWED_COVER_TYPES.has(cleanUpstream)) {
    return cleanUpstream
  }
  const lower = key.toLowerCase()
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
    return 'image/jpeg'
  }
  if (lower.endsWith('.png')) {
    return 'image/png'
  }
  if (lower.endsWith('.webp')) {
    return 'image/webp'
  }
  if (lower.endsWith('.avif')) {
    return 'image/avif'
  }
  if (lower.endsWith('.gif')) {
    return 'image/gif'
  }
  return 'application/octet-stream'
}

function buildDownloadFileName(title: string, format: AudioFormat): string {
  const ext = format.toLowerCase()
  const base =
    title
      .replace(/[/\\:*?"<>|]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\.+$/g, '') || 'song'
  return `${base}.${ext}`
}

function buildContentDisposition(fileName: string): string {
  const asciiFallback = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  )
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`
}

async function queryPublicSongs(env: Env): Promise<SongRow[]> {
  const result = await env.DB.prepare(
    `${PUBLIC_SONG_SELECT} WHERE s.hidden = 0 ORDER BY s.created_at DESC`,
  ).all<SongRow>()
  return result.results
}

async function queryPublicSongById(env: Env, id: string): Promise<SongRow | null> {
  const row = await env.DB.prepare(`${PUBLIC_SONG_SELECT} WHERE s.id = ? AND s.hidden = 0 LIMIT 1`)
    .bind(id)
    .first<SongRow>()
  return row ?? null
}

function decodeSongId(rawId: string): string | null {
  try {
    const decoded = decodeURIComponent(rawId)
    return decoded.length > 0 && decoded.length <= 128 ? decoded : null
  } catch {
    return null
  }
}

async function handleHealth(env: Env): Promise<Response> {
  let d1: boolean

  try {
    const row = await env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>()
    d1 = row?.ok === 1
  } catch {
    d1 = false
  }

  const storage = hasB2Credentials(env)
  const ok = d1 && storage
  const payload: HealthPayload = { ok, d1, storage }
  return jsonResponse(payload, ok ? 200 : 500, 'no-store')
}

async function handleListSongs(env: Env): Promise<Response> {
  try {
    const rows = await queryPublicSongs(env)
    return jsonResponse({ songs: rows.map(toPublicSong) }, 200, 'private, no-cache')
  } catch {
    return jsonResponse({ error: 'Failed to load songs' }, 500)
  }
}

async function handleGetSong(env: Env, rawId: string): Promise<Response> {
  const id = decodeSongId(rawId)
  if (!id) {
    return jsonResponse({ error: 'Not found' }, 404)
  }
  try {
    const row = await queryPublicSongById(env, id)
    if (!row) {
      return jsonResponse({ error: 'Not found' }, 404)
    }
    return jsonResponse(toPublicSong(row), 200, 'private, no-cache')
  } catch {
    return jsonResponse({ error: 'Failed to load song' }, 500)
  }
}

async function streamFromB2(
  request: Request,
  env: Env,
  storageKey: string,
  contentType: string,
  cacheControl: string,
  extraHeaders?: Record<string, string>,
  supportRange = false,
): Promise<Response> {
  const method = request.method === 'HEAD' ? 'HEAD' : 'GET'
  let upstream: Response
  try {
    upstream = await fetchB2Object(env, storageKey, {
      method,
      range: supportRange ? request.headers.get('range') : null,
      ifRange: supportRange ? request.headers.get('if-range') : null,
      ifNoneMatch: request.headers.get('if-none-match'),
    })
  } catch {
    return jsonResponse({ error: 'Failed to fetch media' }, 502)
  }

  if (upstream.status === 404) {
    return jsonResponse({ error: 'Not found' }, 404)
  }
  if (upstream.status === 304) {
    const notModifiedHeaders = new Headers({
      'cache-control': cacheControl,
      'x-content-type-options': 'nosniff',
    })
    const etag = upstream.headers.get('etag')
    if (etag) {
      notModifiedHeaders.set('etag', etag)
    }
    return new Response(null, { status: 304, headers: notModifiedHeaders })
  }
  if (upstream.status === 416) {
    const rangeHeaders = new Headers({
      'accept-ranges': 'bytes',
      'cache-control': cacheControl,
      'x-content-type-options': 'nosniff',
    })
    const contentRange = upstream.headers.get('content-range')
    if (contentRange) {
      rangeHeaders.set('content-range', contentRange)
    }
    return new Response(null, { status: 416, headers: rangeHeaders })
  }
  if (!upstream.ok) {
    return jsonResponse({ error: 'Failed to fetch media' }, 502)
  }

  const headers = new Headers({
    'content-type': contentType,
    'cache-control': cacheControl,
    'x-content-type-options': 'nosniff',
  })
  if (supportRange) {
    headers.set('accept-ranges', 'bytes')
  }
  for (const headerName of ['content-length', 'content-range', 'etag', 'last-modified']) {
    const value = upstream.headers.get(headerName)
    if (value) {
      headers.set(headerName, value)
    }
  }
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      headers.set(k, v)
    }
  }

  return new Response(method === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    headers,
  })
}

async function handleStreamAudio(request: Request, env: Env, rawId: string): Promise<Response> {
  const id = decodeSongId(rawId)
  if (!id) {
    return jsonResponse({ error: 'Not found' }, 404)
  }
  let row: SongRow | null
  try {
    row = await queryPublicSongById(env, id)
  } catch {
    return jsonResponse({ error: 'Failed to load song' }, 500)
  }
  if (!row) {
    return jsonResponse({ error: 'Not found' }, 404)
  }

  return streamFromB2(
    request,
    env,
    row.audio_key,
    getAudioContentType(row.format),
    'public, max-age=300',
    undefined,
    true,
  )
}

async function handleStreamCover(request: Request, env: Env, rawId: string): Promise<Response> {
  const id = decodeSongId(rawId)
  if (!id) {
    return jsonResponse({ error: 'Not found' }, 404)
  }
  let row: SongRow | null
  try {
    row = await queryPublicSongById(env, id)
  } catch {
    return jsonResponse({ error: 'Failed to load song' }, 500)
  }
  if (!row || !row.cover_key) {
    return jsonResponse({ error: 'Not found' }, 404)
  }

  const upstreamMethod = request.method === 'HEAD' ? 'HEAD' : 'GET'
  let upstream: Response
  try {
    upstream = await fetchB2Object(env, row.cover_key, {
      method: upstreamMethod,
      ifNoneMatch: request.headers.get('if-none-match'),
    })
  } catch {
    return jsonResponse({ error: 'Failed to fetch cover' }, 502)
  }

  if (upstream.status === 404) {
    return jsonResponse({ error: 'Not found' }, 404)
  }
  if (upstream.status === 304) {
    const notModifiedHeaders = new Headers({
      'cache-control': 'public, max-age=300',
      'x-content-type-options': 'nosniff',
    })
    const etag = upstream.headers.get('etag')
    if (etag) {
      notModifiedHeaders.set('etag', etag)
    }
    return new Response(null, { status: 304, headers: notModifiedHeaders })
  }
  if (!upstream.ok) {
    return jsonResponse({ error: 'Failed to fetch cover' }, 502)
  }

  const headers = new Headers({
    'content-type': getCoverContentType(row.cover_key, upstream.headers.get('content-type')),
    'cache-control': 'public, max-age=300',
    'x-content-type-options': 'nosniff',
  })
  for (const headerName of ['content-length', 'etag', 'last-modified']) {
    const value = upstream.headers.get(headerName)
    if (value) {
      headers.set(headerName, value)
    }
  }
  return new Response(upstreamMethod === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    headers,
  })
}

async function handleDownloadSong(request: Request, env: Env, rawId: string): Promise<Response> {
  const id = decodeSongId(rawId)
  if (!id) {
    return jsonResponse({ error: 'Not found' }, 404)
  }
  let row: SongRow | null
  try {
    row = await queryPublicSongById(env, id)
  } catch {
    return jsonResponse({ error: 'Failed to load song' }, 500)
  }
  if (!row) {
    return jsonResponse({ error: 'Not found' }, 404)
  }
  if (row.allow_download !== 1) {
    return jsonResponse({ error: 'Downloads are disabled for this song' }, 403, 'no-store')
  }

  const fileName = buildDownloadFileName(row.title, row.format)
  return streamFromB2(
    request,
    env,
    row.audio_key,
    getAudioContentType(row.format),
    'private, no-store',
    { 'content-disposition': buildContentDisposition(fileName) },
    false,
  )
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const { pathname } = url
    const method = request.method
    const isRead = method === 'GET' || method === 'HEAD'

    if (pathname === '/api/health' && method === 'GET') {
      return handleHealth(env)
    }

    if (pathname === '/api/songs' && method === 'GET') {
      return handleListSongs(env)
    }

    const songMatch = /^\/api\/songs\/([^/]+)$/.exec(pathname)
    if (songMatch && method === 'GET') {
      return handleGetSong(env, songMatch[1])
    }

    const audioMatch = /^\/api\/songs\/([^/]+)\/audio$/.exec(pathname)
    if (audioMatch && isRead) {
      return handleStreamAudio(request, env, audioMatch[1])
    }

    const coverMatch = /^\/api\/songs\/([^/]+)\/cover$/.exec(pathname)
    if (coverMatch && isRead) {
      return handleStreamCover(request, env, coverMatch[1])
    }

    const downloadMatch = /^\/api\/songs\/([^/]+)\/download$/.exec(pathname)
    if (downloadMatch && method === 'GET') {
      return handleDownloadSong(request, env, downloadMatch[1])
    }

    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return jsonResponse({ error: 'Not found' }, 404)
    }

    return new Response('Not found', { status: 404 })
  },
} satisfies ExportedHandler<Env>
