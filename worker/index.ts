import {
  checkLoginRateLimit,
  clearLoginAttempts,
  clearSessionCookie,
  createSessionCookie,
  getClientIpKey,
  hasAuthSecrets,
  isAuthenticatedAdmin,
  isValidAdminOrigin,
  recordFailedLogin,
  verifyPasswordConstantTime,
  type AuthEnv,
} from './auth.ts'
import { deleteB2Object, fetchB2Object, hasB2Credentials, putB2Object } from './b2.ts'

type WorkerEnv = AuthEnv
type AudioFormat = 'WAV' | 'FLAC'

const MAX_AUDIO_BYTES = 95 * 1024 * 1024
const MAX_COVER_BYTES = 5 * 1024 * 1024
const MAX_TOTAL_STORAGE_BYTES = 9_000_000_000
const PENDING_UPLOAD_TTL_MS = 60 * 60 * 1000
const MAX_TITLE_LENGTH = 120
const MAX_DESCRIPTION_LENGTH = 2000
const MAX_LYRICS_LENGTH = 10_000
const MAX_SONG_BODY_BYTES = 131_072
const STATS_HOUR_WINDOW_MS = 60 * 60 * 1000
const STATS_MAX_EVENTS_PER_HOUR = 30
const PUBLIC_SITE_ORIGIN = 'https://songreviewweb.tabahi.workers.dev'
const SITE_NAME = 'SongReviewWeb'
const DEFAULT_OG_IMAGE_URL = `${PUBLIC_SITE_ORIGIN}/og-default.jpg`
const DEFAULT_OG_IMAGE_ALT = 'SongReviewWeb — Tabahi on the beat'

interface SongRow {
  id: string
  title: string
  description: string
  lyrics?: string
  cover_key: string | null
  cover_size_bytes: number
  hidden: number
  allow_download: number
  created_at: string
  version_number: number
  audio_key: string
  format: AudioFormat
  size_bytes: number
  duration: number
  notes: string
}

interface PendingUploadRow {
  id: string
  title: string
  description: string
  lyrics: string
  allow_download: number
  audio_key: string
  audio_format: AudioFormat
  audio_size_bytes: number
  duration: number
  audio_uploaded: number
  cover_key: string | null
  cover_size_bytes: number
  cover_content_type: string | null
  cover_uploaded: number
  created_at: string
  expires_at_ms: number
}

interface SongDto {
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
  hidden?: boolean
  lyrics?: string
}

interface HealthPayload {
  ok: boolean
  d1: boolean
  storage: boolean
}

const SONG_LIST_SELECT = `
  SELECT
    s.id,
    s.title,
    s.description,
    s.cover_key,
    s.cover_size_bytes,
    s.hidden,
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

const SONG_DETAIL_SELECT = `
  SELECT
    s.id,
    s.title,
    s.description,
    s.lyrics,
    s.cover_key,
    s.cover_size_bytes,
    s.hidden,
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

const ALLOWED_COVER_TYPES = new Map<string, string>([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/avif', 'avif'],
  ['image/gif', 'gif'],
])

const WAV_MIME_TYPES = new Set(['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave'])
const FLAC_MIME_TYPES = new Set(['audio/flac', 'audio/x-flac'])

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

function computeVersionToken(input: string): string {
  // Fast deterministic dual 32-bit FNV-1a hex token derived from D1 storage metadata.
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i)
    h1 ^= ch
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= ch + i
    h2 = Math.imul(h2, 0x85ebca6b)
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, '0')
  const p2 = (h2 >>> 0).toString(16).padStart(4, '0').slice(-4)
  return `${p1}${p2}`
}

function getCoverVersion(row: SongRow): string | null {
  if (!row.cover_key || row.cover_key.trim().length === 0) {
    return null
  }
  return computeVersionToken(`${row.cover_key}:${row.cover_size_bytes}`)
}

function getAudioVersion(row: SongRow): string {
  return computeVersionToken(`${row.version_number}:${row.audio_key}:${row.size_bytes}`)
}

function etagMatches(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) {
    return false
  }
  const trimmed = ifNoneMatch.trim()
  if (trimmed === '*') {
    return true
  }
  const bareTarget = etag.replace(/^W\//i, '')
  return trimmed.split(',').some((candidate) => {
    const cleaned = candidate.trim().replace(/^W\//i, '')
    return cleaned === bareTarget
  })
}

function parseLyricsField(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, value: '' }
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Lyrics must be plain text.' }
  }
  const normalized = raw.replace(/\r\n?/g, '\n').trim()
  if (normalized.length > MAX_LYRICS_LENGTH) {
    return { ok: false, error: 'Lyrics must be 10,000 characters or fewer.' }
  }
  return { ok: true, value: normalized }
}

function toSongDto(row: SongRow, includeHiddenField: boolean, includeLyrics = false): SongDto {
  const encodedId = encodeURIComponent(row.id)
  const coverVersion = getCoverVersion(row)
  const audioVersion = getAudioVersion(row)
  const hasCustomCover = coverVersion !== null
  const dto: SongDto = {
    id: row.id,
    title: row.title,
    description: row.description,
    hasCustomCover,
    coverUrl: hasCustomCover ? `/api/songs/${encodedId}/cover?v=${coverVersion}` : null,
    audioUrl: `/api/songs/${encodedId}/audio?v=${audioVersion}`,
    audioFormat: row.format,
    fileSizeBytes: row.size_bytes,
    durationSeconds: row.duration,
    uploadedAt: row.created_at,
    allowDownload: row.allow_download === 1,
    versionNumber: row.version_number,
    versionNotes: row.notes,
  }
  if (includeHiddenField) {
    dto.hidden = row.hidden === 1
  }
  if (includeLyrics) {
    dto.lyrics = typeof row.lyrics === 'string' ? row.lyrics : ''
  }
  return dto
}

function getAudioContentType(format: AudioFormat): string {
  return format === 'FLAC' ? 'audio/flac' : 'audio/wav'
}

function normalizeMime(raw: string | null): string {
  return raw?.split(';')[0]?.trim().toLowerCase() ?? ''
}

function isAllowedAudioMime(format: AudioFormat, rawMime: string | null): boolean {
  const mime = normalizeMime(rawMime)
  if (format === 'WAV') {
    return WAV_MIME_TYPES.has(mime)
  }
  return FLAC_MIME_TYPES.has(mime)
}

function getCoverContentType(key: string, upstreamType: string | null): string {
  const cleanUpstream = normalizeMime(upstreamType)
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

function decodeId(rawId: string): string | null {
  try {
    const decoded = decodeURIComponent(rawId)
    return decoded.length > 0 && decoded.length <= 128 ? decoded : null
  } catch {
    return null
  }
}

function createSlugId(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
  const suffix = crypto.randomUUID().slice(0, 8)
  return `${base || 'song'}-${suffix}`
}

async function readJsonBody(request: Request, maxBytes = 16_384): Promise<Record<string, unknown> | null> {
  const declaredLen = Number(request.headers.get('content-length') ?? '0')
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    return null
  }
  try {
    const text = await request.text()
    if (text.length > maxBytes) {
      return null
    }
    const parsed = JSON.parse(text) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null
    }
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

function parseStrictContentLength(header: string | null): number | null {
  if (!header || !/^\d+$/.test(header.trim())) {
    return null
  }
  const value = Number(header.trim())
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

/**
 * Wraps request.body in a zero-buffering TransformStream that enforces an exact
 * byte ceiling and expected Content-Length while streaming straight into B2.
 */
function createCheckedByteStream(
  source: ReadableStream<Uint8Array>,
  expectedBytes: number,
  maxBytes: number,
): ReadableStream<Uint8Array> {
  let seen = 0
  return source.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        seen += chunk.byteLength
        if (seen > maxBytes || seen > expectedBytes) {
          controller.error(new Error('Upload exceeded allowed size'))
          return
        }
        controller.enqueue(chunk)
      },
      flush(controller) {
        if (seen !== expectedBytes) {
          controller.error(new Error('Upload size mismatch'))
        }
      },
    }),
  )
}

async function getCurrentStorageUsageBytes(env: WorkerEnv): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT
       COALESCE((SELECT SUM(size_bytes) FROM versions), 0) +
       COALESCE((SELECT SUM(cover_size_bytes) FROM songs), 0) +
       COALESCE((SELECT SUM(audio_size_bytes + cover_size_bytes) FROM pending_uploads WHERE expires_at_ms > ?), 0)
       AS total_bytes`,
  )
    .bind(Date.now())
    .first<{ total_bytes: number }>()
  return Number(row?.total_bytes ?? 0)
}

async function querySongs(env: WorkerEnv, includeHidden: boolean): Promise<SongRow[]> {
  const where = includeHidden ? '' : 'WHERE s.hidden = 0'
  const result = await env.DB.prepare(`${SONG_LIST_SELECT} ${where} ORDER BY s.created_at DESC`).all<SongRow>()
  return result.results
}

async function querySongById(
  env: WorkerEnv,
  id: string,
  includeHidden: boolean,
  includeLyrics = false,
): Promise<SongRow | null> {
  const select = includeLyrics ? SONG_DETAIL_SELECT : SONG_LIST_SELECT
  const where = includeHidden ? 'WHERE s.id = ?' : 'WHERE s.id = ? AND s.hidden = 0'
  const row = await env.DB.prepare(`${select} ${where} LIMIT 1`).bind(id).first<SongRow>()
  return row ?? null
}

async function requireAdmin(request: Request, env: WorkerEnv): Promise<Response | null> {
  const method = request.method.toUpperCase()
  const isSafe = method === 'GET' || method === 'HEAD'
  if (!isValidAdminOrigin(request, isSafe)) {
    return jsonResponse({ error: 'Forbidden' }, 403)
  }
  const authed = await isAuthenticatedAdmin(request, env)
  if (!authed) {
    return jsonResponse({ error: 'Unauthorized' }, 401)
  }
  return null
}

async function safeReadS3ErrorCode(response: Response): Promise<string> {
  try {
    const text = (await response.text()).slice(0, 1024)
    const match = /<Code>([A-Za-z0-9_.-]+)<\/Code>/.exec(text)
    return match?.[1] ?? 'unknown'
  } catch {
    return 'unreadable'
  }
}

function logServerError(event: string, meta: Record<string, string | number>): void {
  console.error(event, JSON.stringify(meta))
}

async function handleHealth(env: WorkerEnv): Promise<Response> {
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

async function handleSession(request: Request, env: WorkerEnv): Promise<Response> {
  if (!isValidAdminOrigin(request, true)) {
    return jsonResponse({ error: 'Forbidden' }, 403)
  }
  const authenticated = await isAuthenticatedAdmin(request, env)
  return jsonResponse({ authenticated, configured: hasAuthSecrets(env) }, 200, 'no-store')
}

async function handleLogin(request: Request, env: WorkerEnv): Promise<Response> {
  if (!isValidAdminOrigin(request, false)) {
    return jsonResponse({ error: 'Forbidden' }, 403)
  }
  if (!hasAuthSecrets(env) || !env.ADMIN_PASSWORD || !env.SESSION_SECRET) {
    return jsonResponse({ error: 'Admin login is not configured.' }, 503)
  }

  const ipKey = getClientIpKey(request)
  try {
    const limit = await checkLoginRateLimit(env, ipKey)
    if (!limit.allowed) {
      return new Response(
        JSON.stringify({ error: 'Too many failed attempts. Try again later.' }),
        {
          status: 429,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
            'retry-after': String(limit.retryAfterSeconds),
            'x-content-type-options': 'nosniff',
          },
        },
      )
    }
  } catch {
    return jsonResponse({ error: 'Unable to verify login right now.' }, 500)
  }

  const body = await readJsonBody(request, 2048)
  const password = body && typeof body.password === 'string' ? body.password : null
  if (password === null || password.length === 0 || password.length > 512) {
    return jsonResponse({ error: 'Enter your password.' }, 400)
  }

  const matches = await verifyPasswordConstantTime(password, env.ADMIN_PASSWORD, env.SESSION_SECRET)
  if (!matches) {
    try {
      const outcome = await recordFailedLogin(env, ipKey)
      if (outcome.blocked) {
        return new Response(
          JSON.stringify({ error: 'Too many failed attempts. Try again later.' }),
          {
            status: 429,
            headers: {
              'content-type': 'application/json; charset=utf-8',
              'cache-control': 'no-store',
              'retry-after': String(outcome.retryAfterSeconds),
              'x-content-type-options': 'nosniff',
            },
          },
        )
      }
    } catch {
      // Fall through to generic 401.
    }
    return jsonResponse({ error: 'Incorrect password.' }, 401)
  }

  try {
    await clearLoginAttempts(env, ipKey)
  } catch {
    // Non-fatal cleanup.
  }

  const cookie = await createSessionCookie(env.SESSION_SECRET)
  return new Response(JSON.stringify({ authenticated: true }), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'set-cookie': cookie,
      'x-content-type-options': 'nosniff',
    },
  })
}

function handleLogout(request: Request): Response {
  if (!isValidAdminOrigin(request, false)) {
    return jsonResponse({ error: 'Forbidden' }, 403)
  }
  return new Response(JSON.stringify({ authenticated: false }), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'set-cookie': clearSessionCookie(),
      'x-content-type-options': 'nosniff',
    },
  })
}

async function handleListSongs(env: WorkerEnv, isAdminRoute: boolean): Promise<Response> {
  try {
    const rows = await querySongs(env, isAdminRoute)
    return jsonResponse(
      { songs: rows.map((row) => toSongDto(row, isAdminRoute)) },
      200,
      isAdminRoute ? 'no-store' : 'private, no-cache',
    )
  } catch {
    return jsonResponse({ error: 'Failed to load songs' }, 500)
  }
}

async function handleGetSong(
  env: WorkerEnv,
  rawId: string,
  isAdminRoute: boolean,
): Promise<Response> {
  const id = decodeId(rawId)
  if (!id) {
    return jsonResponse({ error: 'Not found' }, 404)
  }
  try {
    const row = await querySongById(env, id, isAdminRoute, true)
    if (!row) {
      return jsonResponse({ error: 'Not found' }, 404)
    }
    return jsonResponse(
      toSongDto(row, isAdminRoute, true),
      200,
      isAdminRoute ? 'no-store' : 'private, no-cache',
    )
  } catch {
    return jsonResponse({ error: 'Failed to load song' }, 500)
  }
}

async function streamFromB2(
  request: Request,
  env: WorkerEnv,
  storageKey: string,
  contentType: string,
  cacheControl: string,
  extraHeaders?: Record<string, string>,
  supportRange = false,
  logContext?: { route: string; songId: string },
  etagOverride?: string,
  forwardIfRange = true,
): Promise<Response> {
  const method = request.method === 'HEAD' ? 'HEAD' : 'GET'
  let upstream: Response
  try {
    upstream = await fetchB2Object(env, storageKey, {
      method,
      range: supportRange ? request.headers.get('range') : null,
      ifRange: supportRange && forwardIfRange ? request.headers.get('if-range') : null,
      ifNoneMatch: etagOverride ? null : request.headers.get('if-none-match'),
    })
  } catch (err: unknown) {
    logServerError('b2_fetch_throw', {
      route: logContext?.route ?? 'media',
      songId: logContext?.songId ?? 'unknown',
      errorName: err instanceof Error ? err.name : 'Unknown',
    })
    return jsonResponse({ error: 'Failed to fetch media' }, 502)
  }

  if (upstream.status === 404) {
    logServerError('b2_object_missing', {
      route: logContext?.route ?? 'media',
      songId: logContext?.songId ?? 'unknown',
      status: 404,
    })
    return jsonResponse({ error: 'Not found' }, 404)
  }
  if (upstream.status === 304) {
    const notModifiedHeaders = new Headers({
      'cache-control': cacheControl,
      'x-content-type-options': 'nosniff',
    })
    const etag = etagOverride ?? upstream.headers.get('etag')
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
    const s3Code = await safeReadS3ErrorCode(upstream)
    logServerError('b2_upstream_error', {
      route: logContext?.route ?? 'media',
      songId: logContext?.songId ?? 'unknown',
      status: upstream.status,
      code: s3Code,
    })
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
  for (const headerName of ['content-length', 'content-range', 'last-modified']) {
    const value = upstream.headers.get(headerName)
    if (value) {
      headers.set(headerName, value)
    }
  }
  const finalEtag = etagOverride ?? upstream.headers.get('etag')
  if (finalEtag) {
    headers.set('etag', finalEtag)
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

async function handleStreamAudio(request: Request, env: WorkerEnv, rawId: string): Promise<Response> {
  const id = decodeId(rawId)
  if (!id) {
    return jsonResponse({ error: 'Not found' }, 404)
  }
  const isAdmin = await isAuthenticatedAdmin(request, env)
  let row: SongRow | null
  try {
    row = await querySongById(env, id, isAdmin)
  } catch (err: unknown) {
    logServerError('d1_query_error', {
      route: 'audio',
      songId: id,
      errorName: err instanceof Error ? err.name : 'Unknown',
    })
    return jsonResponse({ error: 'Failed to load song' }, 500)
  }
  if (!row) {
    return jsonResponse({ error: 'Not found' }, 404)
  }

  const url = new URL(request.url)
  const audioVersion = getAudioVersion(row)
  const matchesVersion = url.searchParams.get('v') === audioVersion
  const etag = `"au-${audioVersion}"`
  const cacheControl =
    row.hidden === 1
      ? 'private, no-store'
      : matchesVersion
        ? 'public, max-age=3600, must-revalidate'
        : 'public, max-age=300'

  // Answer conditional requests directly from D1 metadata without hitting B2.
  if (
    row.hidden === 0 &&
    !request.headers.get('range') &&
    etagMatches(request.headers.get('if-none-match'), etag)
  ) {
    return new Response(null, {
      status: 304,
      headers: {
        etag,
        'cache-control': cacheControl,
        'x-content-type-options': 'nosniff',
      },
    })
  }

  // Evaluate If-Range against the Worker's own D1-derived ETag rather than forwarding
  // the synthetic ETag to Backblaze B2 (which only knows its own S3 MD5 ETag).
  const rawIfRange = request.headers.get('if-range')?.trim() ?? null
  const hasRange = Boolean(request.headers.get('range'))
  const ifRangeAllowsRange = !rawIfRange || etagMatches(rawIfRange, etag)
  const supportRange = hasRange && ifRangeAllowsRange

  return streamFromB2(
    request,
    env,
    row.audio_key,
    getAudioContentType(row.format),
    cacheControl,
    undefined,
    supportRange,
    { route: 'audio', songId: id },
    etag,
    false,
  )
}

async function handleStreamCover(
  request: Request,
  env: WorkerEnv,
  rawId: string,
  ctx: ExecutionContext,
): Promise<Response> {
  const id = decodeId(rawId)
  if (!id) {
    return jsonResponse({ error: 'Not found' }, 404)
  }
  const isAdmin = await isAuthenticatedAdmin(request, env)
  let row: SongRow | null
  try {
    row = await querySongById(env, id, isAdmin)
  } catch {
    return jsonResponse({ error: 'Failed to load song' }, 500)
  }
  if (!row || !row.cover_key) {
    return jsonResponse({ error: 'Not found' }, 404)
  }

  const coverVersion = getCoverVersion(row)
  if (!coverVersion) {
    return jsonResponse({ error: 'Not found' }, 404)
  }

  const url = new URL(request.url)
  const matchesVersion = url.searchParams.get('v') === coverVersion
  const etag = `"cv-${coverVersion}"`
  const cacheControl =
    row.hidden === 1
      ? 'private, no-store'
      : matchesVersion
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=300'

  // Answer conditional requests directly from D1 metadata without hitting B2.
  if (row.hidden === 0 && etagMatches(request.headers.get('if-none-match'), etag)) {
    return new Response(null, {
      status: 304,
      headers: {
        etag,
        'cache-control': cacheControl,
        'x-content-type-options': 'nosniff',
      },
    })
  }

  // Use Cloudflare edge cache for public versioned covers (after the D1 visibility check).
  const canUseEdgeCache = row.hidden === 0 && matchesVersion && request.method === 'GET'
  const cacheKeyUrl = new URL(request.url)
  cacheKeyUrl.search = `?v=${coverVersion}`
  const cacheKey = new Request(cacheKeyUrl.toString(), { method: 'GET' })
  if (canUseEdgeCache) {
    try {
      const cache = caches.default
      const cached = await cache.match(cacheKey)
      if (cached) {
        return cached
      }
    } catch {
      // Edge cache unavailable in some local environments; continue to B2.
    }
  }

  const upstreamMethod = request.method === 'HEAD' ? 'HEAD' : 'GET'
  let upstream: Response
  try {
    upstream = await fetchB2Object(env, row.cover_key, {
      method: upstreamMethod,
    })
  } catch (err: unknown) {
    logServerError('b2_fetch_throw', {
      route: 'cover',
      songId: id,
      errorName: err instanceof Error ? err.name : 'Unknown',
    })
    return jsonResponse({ error: 'Failed to fetch cover' }, 502)
  }

  if (upstream.status === 404) {
    logServerError('b2_object_missing', { route: 'cover', songId: id, status: 404 })
    return jsonResponse({ error: 'Not found' }, 404)
  }
  if (!upstream.ok) {
    const s3Code = await safeReadS3ErrorCode(upstream)
    logServerError('b2_upstream_error', {
      route: 'cover',
      songId: id,
      status: upstream.status,
      code: s3Code,
    })
    return jsonResponse({ error: 'Failed to fetch cover' }, 502)
  }

  const headers = new Headers({
    'content-type': getCoverContentType(row.cover_key, upstream.headers.get('content-type')),
    'cache-control': cacheControl,
    etag,
    'x-content-type-options': 'nosniff',
  })
  for (const headerName of ['content-length', 'last-modified']) {
    const value = upstream.headers.get(headerName)
    if (value) {
      headers.set(headerName, value)
    }
  }
  const response = new Response(upstreamMethod === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    headers,
  })
  if (canUseEdgeCache && response.status === 200) {
    try {
      ctx.waitUntil(caches.default.put(cacheKey, response.clone()))
    } catch {
      // Ignore edge cache write errors.
    }
  }
  return response
}

async function handleDownloadSong(request: Request, env: WorkerEnv, rawId: string): Promise<Response> {
  const id = decodeId(rawId)
  if (!id) {
    return jsonResponse({ error: 'Not found' }, 404)
  }
  const isAdmin = await isAuthenticatedAdmin(request, env)
  let row: SongRow | null
  try {
    row = await querySongById(env, id, isAdmin)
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
    { route: 'download', songId: id },
  )
}

async function handleCreateUpload(request: Request, env: WorkerEnv): Promise<Response> {
  const body = await readJsonBody(request, MAX_SONG_BODY_BYTES)
  if (!body) {
    return jsonResponse({ error: 'Invalid upload request.' }, 400)
  }

  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const description = typeof body.description === 'string' ? body.description.trim() : ''
  const parsedLyrics = parseLyricsField(body.lyrics)
  const allowDownload = typeof body.allowDownload === 'boolean' ? body.allowDownload : true
  const audioFormat = body.audioFormat === 'WAV' || body.audioFormat === 'FLAC' ? body.audioFormat : null
  const audioSizeBytes =
    typeof body.audioSizeBytes === 'number' && Number.isSafeInteger(body.audioSizeBytes)
      ? body.audioSizeBytes
      : 0
  const durationSeconds =
    typeof body.durationSeconds === 'number' &&
    Number.isFinite(body.durationSeconds) &&
    body.durationSeconds >= 0 &&
    body.durationSeconds <= 86_400
      ? body.durationSeconds
      : 0

  if (title.length === 0 || title.length > MAX_TITLE_LENGTH) {
    return jsonResponse({ error: `Song name must be 1 to ${MAX_TITLE_LENGTH} characters.` }, 400)
  }
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    return jsonResponse({ error: 'Description is too long.' }, 400)
  }
  if (!parsedLyrics.ok) {
    return jsonResponse({ error: parsedLyrics.error }, 400)
  }
  if (!audioFormat) {
    return jsonResponse({ error: 'Only WAV and FLAC files are allowed.' }, 400)
  }
  if (audioSizeBytes <= 0 || audioSizeBytes > MAX_AUDIO_BYTES) {
    return jsonResponse({ error: 'Audio file must be between 1 byte and 95 MB.' }, 413)
  }

  let coverKey: string | null = null
  let coverSizeBytes = 0
  let coverContentType: string | null = null

  if (body.coverContentType !== undefined && body.coverContentType !== null) {
    const rawType = typeof body.coverContentType === 'string' ? normalizeMime(body.coverContentType) : ''
    const ext = ALLOWED_COVER_TYPES.get(rawType)
    if (!ext) {
      return jsonResponse({ error: 'Cover image must be JPEG, PNG, WebP, AVIF, or GIF.' }, 400)
    }
    const rawSize =
      typeof body.coverSizeBytes === 'number' && Number.isSafeInteger(body.coverSizeBytes)
        ? body.coverSizeBytes
        : 0
    if (rawSize <= 0 || rawSize > MAX_COVER_BYTES) {
      return jsonResponse({ error: 'Cover image must be between 1 byte and 5 MB.' }, 413)
    }
    coverContentType = rawType
    coverSizeBytes = rawSize
    coverKey = '' // Assigned below once uploadId is generated.
  }

  try {
    const usedBytes = await getCurrentStorageUsageBytes(env)
    if (usedBytes + audioSizeBytes + coverSizeBytes > MAX_TOTAL_STORAGE_BYTES) {
      return jsonResponse({ error: 'Storage limit reached (9 GB max).' }, 507)
    }

    const uploadId = createSlugId(title)
    const audioKey = `songs/${uploadId}/v1-${crypto.randomUUID().slice(0, 8)}.${audioFormat.toLowerCase()}`
    if (coverContentType !== null) {
      const ext = ALLOWED_COVER_TYPES.get(coverContentType) ?? 'png'
      coverKey = `songs/${uploadId}/cover-${crypto.randomUUID().slice(0, 8)}.${ext}`
    }

    const now = new Date().toISOString()
    const expiresAtMs = Date.now() + PENDING_UPLOAD_TTL_MS

    await env.DB.prepare(
      `INSERT INTO pending_uploads (
         id, title, description, lyrics, allow_download,
         audio_key, audio_format, audio_size_bytes, duration, audio_uploaded,
         cover_key, cover_size_bytes, cover_content_type, cover_uploaded,
         created_at, expires_at_ms
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 0, ?, ?)`,
    )
      .bind(
        uploadId,
        title,
        description,
        parsedLyrics.value,
        allowDownload ? 1 : 0,
        audioKey,
        audioFormat,
        audioSizeBytes,
        durationSeconds,
        coverKey,
        coverSizeBytes,
        coverContentType,
        now,
        expiresAtMs,
      )
      .run()

    return jsonResponse({ uploadId, songId: uploadId, hasCover: coverKey !== null }, 201)
  } catch {
    return jsonResponse({ error: 'Could not start upload.' }, 500)
  }
}

async function getPendingUpload(env: WorkerEnv, rawId: string): Promise<PendingUploadRow | null> {
  const id = decodeId(rawId)
  if (!id) {
    return null
  }
  const row = await env.DB.prepare(
    'SELECT * FROM pending_uploads WHERE id = ? AND expires_at_ms > ? LIMIT 1',
  )
    .bind(id, Date.now())
    .first<PendingUploadRow>()
  return row ?? null
}

async function handleUploadAudioStream(
  request: Request,
  env: WorkerEnv,
  rawId: string,
): Promise<Response> {
  let pending: PendingUploadRow | null
  try {
    pending = await getPendingUpload(env, rawId)
  } catch {
    return jsonResponse({ error: 'Could not check upload session.' }, 500)
  }
  if (!pending) {
    return jsonResponse({ error: 'Upload session not found or expired.' }, 404)
  }
  if (!request.body) {
    return jsonResponse({ error: 'Missing audio file body.' }, 400)
  }
  if (!isAllowedAudioMime(pending.audio_format, request.headers.get('content-type'))) {
    return jsonResponse({ error: 'Invalid audio file type.' }, 415)
  }
  const declaredLen = parseStrictContentLength(request.headers.get('content-length'))
  if (declaredLen === null || declaredLen > MAX_AUDIO_BYTES) {
    return jsonResponse({ error: 'Audio file must be between 1 byte and 95 MB.' }, 413)
  }
  if (declaredLen !== pending.audio_size_bytes) {
    return jsonResponse({ error: 'Audio file size does not match upload session.' }, 400)
  }

  try {
    const checkedBody = createCheckedByteStream(request.body, declaredLen, MAX_AUDIO_BYTES)
    const upstream = await putB2Object(env, pending.audio_key, {
      body: checkedBody,
      contentType: getAudioContentType(pending.audio_format),
      contentLength: declaredLen,
    })
    if (!upstream.ok) {
      await deleteB2Object(env, pending.audio_key).catch(() => false)
      return jsonResponse({ error: 'Storage upload failed.' }, 502)
    }
  } catch {
    await deleteB2Object(env, pending.audio_key).catch(() => false)
    return jsonResponse({ error: 'Audio upload failed or exceeded allowed size.' }, 400)
  }

  try {
    await env.DB.prepare('UPDATE pending_uploads SET audio_uploaded = 1 WHERE id = ?')
      .bind(pending.id)
      .run()
    return jsonResponse({ ok: true }, 200)
  } catch {
    return jsonResponse({ error: 'Could not update upload session.' }, 500)
  }
}

async function handleUploadCoverStream(
  request: Request,
  env: WorkerEnv,
  rawId: string,
): Promise<Response> {
  let pending: PendingUploadRow | null
  try {
    pending = await getPendingUpload(env, rawId)
  } catch {
    return jsonResponse({ error: 'Could not check upload session.' }, 500)
  }
  if (!pending || !pending.cover_key || !pending.cover_content_type) {
    return jsonResponse({ error: 'Cover upload not found or expired.' }, 404)
  }
  if (!request.body) {
    return jsonResponse({ error: 'Missing cover image body.' }, 400)
  }
  const contentType = normalizeMime(request.headers.get('content-type'))
  if (contentType !== pending.cover_content_type || !ALLOWED_COVER_TYPES.has(contentType)) {
    return jsonResponse({ error: 'Invalid cover image type.' }, 415)
  }
  const declaredLen = parseStrictContentLength(request.headers.get('content-length'))
  if (declaredLen === null || declaredLen > MAX_COVER_BYTES) {
    return jsonResponse({ error: 'Cover image must be between 1 byte and 5 MB.' }, 413)
  }
  if (declaredLen !== pending.cover_size_bytes) {
    return jsonResponse({ error: 'Cover image size does not match upload session.' }, 400)
  }

  try {
    const checkedBody = createCheckedByteStream(request.body, declaredLen, MAX_COVER_BYTES)
    const upstream = await putB2Object(env, pending.cover_key, {
      body: checkedBody,
      contentType,
      contentLength: declaredLen,
    })
    if (!upstream.ok) {
      await deleteB2Object(env, pending.cover_key).catch(() => false)
      return jsonResponse({ error: 'Storage upload failed.' }, 502)
    }
  } catch {
    await deleteB2Object(env, pending.cover_key).catch(() => false)
    return jsonResponse({ error: 'Cover upload failed or exceeded allowed size.' }, 400)
  }

  try {
    await env.DB.prepare('UPDATE pending_uploads SET cover_uploaded = 1 WHERE id = ?')
      .bind(pending.id)
      .run()
    return jsonResponse({ ok: true }, 200)
  } catch {
    return jsonResponse({ error: 'Could not update upload session.' }, 500)
  }
}

async function handleCompleteUpload(env: WorkerEnv, rawId: string): Promise<Response> {
  let pending: PendingUploadRow | null
  try {
    pending = await getPendingUpload(env, rawId)
  } catch {
    return jsonResponse({ error: 'Could not load upload session.' }, 500)
  }
  if (!pending) {
    return jsonResponse({ error: 'Upload session not found or expired.' }, 404)
  }
  if (pending.audio_uploaded !== 1) {
    return jsonResponse({ error: 'Audio file upload is incomplete.' }, 400)
  }
  if (pending.cover_key && pending.cover_uploaded !== 1) {
    return jsonResponse({ error: 'Cover image upload is incomplete.' }, 400)
  }

  const versionId = `${pending.id}-v1`
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO songs (id, title, description, lyrics, cover_key, cover_size_bytes, hidden, allow_download, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      ).bind(
        pending.id,
        pending.title,
        pending.description,
        pending.lyrics,
        pending.cover_key,
        pending.cover_key ? pending.cover_size_bytes : 0,
        pending.allow_download,
        pending.created_at,
      ),
      env.DB.prepare(
        `INSERT INTO versions (id, song_id, version_number, audio_key, format, size_bytes, duration, notes, created_at)
         VALUES (?, ?, 1, ?, ?, ?, ?, '', ?)`,
      ).bind(
        versionId,
        pending.id,
        pending.audio_key,
        pending.audio_format,
        pending.audio_size_bytes,
        pending.duration,
        pending.created_at,
      ),
      env.DB.prepare('DELETE FROM pending_uploads WHERE id = ?').bind(pending.id),
    ])

    const created = await querySongById(env, pending.id, true, true)
    if (!created) {
      return jsonResponse({ error: 'Song saved but could not be loaded.' }, 500)
    }
    return jsonResponse(toSongDto(created, true, true), 201)
  } catch {
    return jsonResponse({ error: 'Could not finalize song upload.' }, 500)
  }
}

async function handleAbortUpload(env: WorkerEnv, rawId: string): Promise<Response> {
  const id = decodeId(rawId)
  if (!id) {
    return jsonResponse({ error: 'Not found' }, 404)
  }
  try {
    const pending = await env.DB.prepare('SELECT * FROM pending_uploads WHERE id = ? LIMIT 1')
      .bind(id)
      .first<PendingUploadRow>()
    if (!pending) {
      return jsonResponse({ ok: true }, 200)
    }
    await Promise.all([
      deleteB2Object(env, pending.audio_key).catch(() => false),
      pending.cover_key ? deleteB2Object(env, pending.cover_key).catch(() => false) : Promise.resolve(true),
    ])
    await env.DB.prepare('DELETE FROM pending_uploads WHERE id = ?').bind(pending.id).run()
    return jsonResponse({ ok: true }, 200)
  } catch {
    return jsonResponse({ error: 'Could not clean up upload.' }, 500)
  }
}

async function handleUpdateSong(
  request: Request,
  env: WorkerEnv,
  rawId: string,
): Promise<Response> {
  const id = decodeId(rawId)
  if (!id) {
    return jsonResponse({ error: 'Not found' }, 404)
  }
  const body = await readJsonBody(request, MAX_SONG_BODY_BYTES)
  if (!body) {
    return jsonResponse({ error: 'Invalid update request.' }, 400)
  }

  let existing: SongRow | null
  try {
    existing = await querySongById(env, id, true, true)
  } catch {
    return jsonResponse({ error: 'Could not load song.' }, 500)
  }
  if (!existing) {
    return jsonResponse({ error: 'Not found' }, 404)
  }

  const nextTitle =
    body.title !== undefined
      ? typeof body.title === 'string'
        ? body.title.trim()
        : ''
      : existing.title
  if (nextTitle.length === 0 || nextTitle.length > MAX_TITLE_LENGTH) {
    return jsonResponse({ error: `Song name must be 1 to ${MAX_TITLE_LENGTH} characters.` }, 400)
  }

  const nextDescription =
    body.description !== undefined
      ? typeof body.description === 'string'
        ? body.description.trim()
        : ''
      : existing.description
  if (nextDescription.length > MAX_DESCRIPTION_LENGTH) {
    return jsonResponse({ error: 'Description is too long.' }, 400)
  }

  let nextLyrics = existing.lyrics ?? ''
  if (body.lyrics !== undefined) {
    const parsedLyrics = parseLyricsField(body.lyrics)
    if (!parsedLyrics.ok) {
      return jsonResponse({ error: parsedLyrics.error }, 400)
    }
    nextLyrics = parsedLyrics.value
  }

  const nextHidden =
    typeof body.hidden === 'boolean' ? (body.hidden ? 1 : 0) : existing.hidden
  const nextAllowDownload =
    typeof body.allowDownload === 'boolean' ? (body.allowDownload ? 1 : 0) : existing.allow_download
  const removeCover = body.removeCover === true

  let nextCoverKey = existing.cover_key
  let nextCoverSize = existing.cover_size_bytes
  if (removeCover && existing.cover_key) {
    nextCoverKey = null
    nextCoverSize = 0
  }

  try {
    await env.DB.prepare(
      `UPDATE songs
       SET title = ?, description = ?, lyrics = ?, hidden = ?, allow_download = ?, cover_key = ?, cover_size_bytes = ?
       WHERE id = ?`,
    )
      .bind(
        nextTitle,
        nextDescription,
        nextLyrics,
        nextHidden,
        nextAllowDownload,
        nextCoverKey,
        nextCoverSize,
        id,
      )
      .run()

    if (removeCover && existing.cover_key) {
      await deleteB2Object(env, existing.cover_key).catch(() => false)
    }

    const updated = await querySongById(env, id, true, true)
    if (!updated) {
      return jsonResponse({ error: 'Not found' }, 404)
    }
    return jsonResponse(toSongDto(updated, true, true), 200)
  } catch {
    return jsonResponse({ error: 'Could not update song.' }, 500)
  }
}

async function handleReplaceSongCover(
  request: Request,
  env: WorkerEnv,
  rawId: string,
): Promise<Response> {
  const id = decodeId(rawId)
  if (!id) {
    return jsonResponse({ error: 'Not found' }, 404)
  }
  let existing: SongRow | null
  try {
    existing = await querySongById(env, id, true)
  } catch {
    return jsonResponse({ error: 'Could not load song.' }, 500)
  }
  if (!existing) {
    return jsonResponse({ error: 'Not found' }, 404)
  }
  if (!request.body) {
    return jsonResponse({ error: 'Missing cover image body.' }, 400)
  }
  const contentType = normalizeMime(request.headers.get('content-type'))
  const ext = ALLOWED_COVER_TYPES.get(contentType)
  if (!ext) {
    return jsonResponse({ error: 'Cover image must be JPEG, PNG, WebP, AVIF, or GIF.' }, 415)
  }
  const declaredLen = parseStrictContentLength(request.headers.get('content-length'))
  if (declaredLen === null || declaredLen > MAX_COVER_BYTES) {
    return jsonResponse({ error: 'Cover image must be between 1 byte and 5 MB.' }, 413)
  }

  try {
    const usedBytes = await getCurrentStorageUsageBytes(env)
    const nextTotal = usedBytes - existing.cover_size_bytes + declaredLen
    if (nextTotal > MAX_TOTAL_STORAGE_BYTES) {
      return jsonResponse({ error: 'Storage limit reached (9 GB max).' }, 507)
    }
  } catch {
    return jsonResponse({ error: 'Could not verify storage quota.' }, 500)
  }

  const newKey = `songs/${id}/cover-${crypto.randomUUID().slice(0, 8)}.${ext}`
  try {
    const checkedBody = createCheckedByteStream(request.body, declaredLen, MAX_COVER_BYTES)
    const upstream = await putB2Object(env, newKey, {
      body: checkedBody,
      contentType,
      contentLength: declaredLen,
    })
    if (!upstream.ok) {
      await deleteB2Object(env, newKey).catch(() => false)
      return jsonResponse({ error: 'Storage upload failed.' }, 502)
    }
  } catch {
    await deleteB2Object(env, newKey).catch(() => false)
    return jsonResponse({ error: 'Cover upload failed or exceeded allowed size.' }, 400)
  }

  try {
    await env.DB.prepare('UPDATE songs SET cover_key = ?, cover_size_bytes = ? WHERE id = ?')
      .bind(newKey, declaredLen, id)
      .run()
    if (existing.cover_key && existing.cover_key !== newKey) {
      await deleteB2Object(env, existing.cover_key).catch(() => false)
    }
    const updated = await querySongById(env, id, true)
    if (!updated) {
      return jsonResponse({ error: 'Not found' }, 404)
    }
    return jsonResponse(toSongDto(updated, true), 200)
  } catch {
    await deleteB2Object(env, newKey).catch(() => false)
    return jsonResponse({ error: 'Could not save new cover.' }, 500)
  }
}

interface SongStatsRow {
  song_id: string
  total_plays: number
  full_listens: number
  percent_sum: number
  session_count: number
}

interface SongListenerCountRow {
  song_id: string
  unique_listeners: number
}

async function hashAnonymousListener(listenerId: string, secret?: string): Promise<string> {
  const input = secret && secret.length > 0 ? `${secret}:${listenerId}` : listenerId
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input)),
  )
  let hex = ''
  for (let i = 0; i < digest.byteLength; i += 1) {
    hex += digest[i].toString(16).padStart(2, '0')
  }
  return hex
}

function isValidListenerId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 16 &&
    value.length <= 64 &&
    /^[A-Za-z0-9-]+$/.test(value)
  )
}

async function handleRecordListen(request: Request, env: WorkerEnv): Promise<Response> {
  if (!isValidAdminOrigin(request, false)) {
    return jsonResponse({ error: 'Forbidden' }, 403)
  }

  // Never count listens while the admin is logged in.
  if (await isAuthenticatedAdmin(request, env)) {
    return jsonResponse({ counted: false, reason: 'admin' }, 200)
  }

  const body = await readJsonBody(request, 2048)
  if (!body) {
    return jsonResponse({ error: 'Invalid stats payload.' }, 400)
  }

  const songId = typeof body.songId === 'string' ? body.songId.trim() : ''
  const listenerId = body.listenerId
  const playedSeconds =
    typeof body.playedSeconds === 'number' && Number.isFinite(body.playedSeconds)
      ? body.playedSeconds
      : -1
  const uniqueSeconds =
    typeof body.uniqueSeconds === 'number' && Number.isFinite(body.uniqueSeconds)
      ? Math.floor(body.uniqueSeconds)
      : -1

  if (songId.length === 0 || songId.length > 128) {
    return jsonResponse({ error: 'Invalid song ID.' }, 400)
  }
  if (!isValidListenerId(listenerId)) {
    return jsonResponse({ error: 'Invalid listener ID.' }, 400)
  }
  if (playedSeconds < 0 || playedSeconds > 86_400 || uniqueSeconds < 0 || uniqueSeconds > 86_400) {
    return jsonResponse({ error: 'Invalid listen duration.' }, 400)
  }

  let song: SongRow | null
  try {
    song = await querySongById(env, songId, false)
  } catch {
    return jsonResponse({ error: 'Could not verify song.' }, 500)
  }
  if (!song) {
    return jsonResponse({ error: 'Not found' }, 404)
  }

  const duration = song.duration > 0 ? song.duration : 0
  if (duration > 0 && playedSeconds > Math.max(duration * 1.5, duration + 60)) {
    return jsonResponse({ error: 'Invalid play duration.' }, 400)
  }

  // Server-side thresholds: 30s or half the song (whichever is shorter); full listen >= 90% unique heard.
  let countedPlay: boolean
  let countedFullListen: boolean
  let percentHeard: number

  if (duration > 0) {
    const playThreshold = Math.min(30, duration * 0.5)
    const totalBuckets = Math.max(1, Math.ceil(duration))
    const clampedUnique = Math.min(uniqueSeconds, totalBuckets)
    countedPlay = playedSeconds >= playThreshold
    percentHeard = Math.min(100, Math.round((clampedUnique / totalBuckets) * 100))
    countedFullListen = countedPlay && percentHeard >= 90
  } else {
    countedPlay = playedSeconds >= 30
    percentHeard = 0
    countedFullListen = false
  }

  if (!countedPlay) {
    return jsonResponse({ counted: false }, 200)
  }

  const nowMs = Date.now()
  const listenerHash = await hashAnonymousListener(listenerId, env.SESSION_SECRET)

  try {
    // Per-song cooldown prevents duplicate replay bursts without storing IP addresses.
    const existingListener = await env.DB.prepare(
      'SELECT last_played_ms FROM song_listeners WHERE song_id = ? AND listener_hash = ? LIMIT 1',
    )
      .bind(song.id, listenerHash)
      .first<{ last_played_ms: number }>()

    const cooldownMs =
      duration > 0 ? Math.max(5_000, Math.min(30_000, Math.floor(duration * 500))) : 30_000
    if (existingListener && nowMs - existingListener.last_played_ms < cooldownMs) {
      return jsonResponse({ counted: false, reason: 'cooldown' }, 200)
    }

    // Per-anonymous-listener hourly cap limits automated spam without storing IPs.
    const rateRow = await env.DB.prepare(
      'SELECT window_start_ms, event_count FROM listen_rate_limits WHERE listener_hash = ? LIMIT 1',
    )
      .bind(listenerHash)
      .first<{ window_start_ms: number; event_count: number }>()

    const withinWindow = rateRow !== null && nowMs - rateRow.window_start_ms < STATS_HOUR_WINDOW_MS
    const nextEventCount = withinWindow ? rateRow.event_count + 1 : 1
    const nextWindowStart = withinWindow ? rateRow.window_start_ms : nowMs
    if (nextEventCount > STATS_MAX_EVENTS_PER_HOUR) {
      return jsonResponse({ error: 'Rate limit exceeded.' }, 429)
    }

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO listen_rate_limits (listener_hash, window_start_ms, event_count)
         VALUES (?, ?, ?)
         ON CONFLICT(listener_hash) DO UPDATE SET
           window_start_ms = excluded.window_start_ms,
           event_count = excluded.event_count`,
      ).bind(listenerHash, nextWindowStart, nextEventCount),
      env.DB.prepare(
        `INSERT INTO song_listeners (song_id, listener_hash, first_played_ms, last_played_ms)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(song_id, listener_hash) DO UPDATE SET
           last_played_ms = excluded.last_played_ms`,
      ).bind(song.id, listenerHash, nowMs, nowMs),
      env.DB.prepare(
        `INSERT INTO song_stats (song_id, total_plays, full_listens, percent_sum, session_count)
         VALUES (?, 1, ?, ?, 1)
         ON CONFLICT(song_id) DO UPDATE SET
           total_plays = song_stats.total_plays + 1,
           full_listens = song_stats.full_listens + excluded.full_listens,
           percent_sum = song_stats.percent_sum + excluded.percent_sum,
           session_count = song_stats.session_count + 1`,
      ).bind(song.id, countedFullListen ? 1 : 0, percentHeard),
    ])

    return jsonResponse({ counted: true, fullListen: countedFullListen, percentHeard }, 200)
  } catch (err: unknown) {
    logServerError('stats_write_error', {
      route: 'stats',
      songId: song.id,
      errorName: err instanceof Error ? err.name : 'Unknown',
    })
    return jsonResponse({ error: 'Could not record stats.' }, 500)
  }
}

async function handleGetAdminStats(env: WorkerEnv): Promise<Response> {
  try {
    const [statsResult, listenerCountsResult, uniqueTotalRow] = await Promise.all([
      env.DB.prepare(
        'SELECT song_id, total_plays, full_listens, percent_sum, session_count FROM song_stats',
      ).all<SongStatsRow>(),
      env.DB.prepare(
        'SELECT song_id, COUNT(*) AS unique_listeners FROM song_listeners GROUP BY song_id',
      ).all<SongListenerCountRow>(),
      env.DB.prepare(
        'SELECT COUNT(DISTINCT listener_hash) AS total_unique FROM song_listeners',
      ).first<{ total_unique: number }>(),
    ])

    const listenerBySong = new Map<string, number>()
    for (const row of listenerCountsResult.results) {
      listenerBySong.set(row.song_id, Number(row.unique_listeners))
    }

    const bySongId: Record<
      string,
      {
        songId: string
        uniqueListeners: number
        totalPlays: number
        fullListens: number
        avgPercentHeard: number
      }
    > = {}

    let totalPlays = 0
    let fullListens = 0
    let percentSum = 0
    let sessionCount = 0

    for (const row of statsResult.results) {
      const plays = Number(row.total_plays)
      const full = Number(row.full_listens)
      const sum = Number(row.percent_sum)
      const sessions = Number(row.session_count)
      bySongId[row.song_id] = {
        songId: row.song_id,
        uniqueListeners: listenerBySong.get(row.song_id) ?? 0,
        totalPlays: plays,
        fullListens: full,
        avgPercentHeard: sessions > 0 ? Math.round(sum / sessions) : 0,
      }
      totalPlays += plays
      fullListens += full
      percentSum += sum
      sessionCount += sessions
    }

    return jsonResponse(
      {
        totals: {
          uniqueListeners: Number(uniqueTotalRow?.total_unique ?? 0),
          totalPlays,
          fullListens,
          avgPercentHeard: sessionCount > 0 ? Math.round(percentSum / sessionCount) : 0,
        },
        bySongId,
      },
      200,
      'no-store',
    )
  } catch (err: unknown) {
    logServerError('stats_read_error', {
      route: 'admin_stats',
      errorName: err instanceof Error ? err.name : 'Unknown',
    })
    return jsonResponse({ error: 'Could not load stats.' }, 500)
  }
}

async function handleDeleteSong(env: WorkerEnv, rawId: string): Promise<Response> {
  const id = decodeId(rawId)
  if (!id) {
    return jsonResponse({ error: 'Not found' }, 404)
  }
  try {
    const songRow = await env.DB.prepare('SELECT id, cover_key FROM songs WHERE id = ? LIMIT 1')
      .bind(id)
      .first<{ id: string; cover_key: string | null }>()
    if (!songRow) {
      return jsonResponse({ error: 'Not found' }, 404)
    }

    const versionRows = await env.DB.prepare(
      'SELECT audio_key FROM versions WHERE song_id = ?',
    )
      .bind(id)
      .all<{ audio_key: string }>()

    const keysToDelete = new Set<string>()
    if (songRow.cover_key) {
      keysToDelete.add(songRow.cover_key)
    }
    for (const v of versionRows.results) {
      keysToDelete.add(v.audio_key)
    }

    await env.DB.prepare('DELETE FROM songs WHERE id = ?').bind(id).run()
    const deleteResults = await Promise.all(
      [...keysToDelete].map((key) => deleteB2Object(env, key).catch(() => false)),
    )
    const storageCleaned = deleteResults.every(Boolean)
    return jsonResponse({ ok: true, storageCleaned }, 200)
  } catch {
    return jsonResponse({ error: 'Could not delete song.' }, 500)
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function normalizeMetaText(raw: string, maxLength: number): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim()
  if (collapsed.length <= maxLength) {
    return collapsed
  }
  return `${collapsed.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`
}

function buildSongMetaTagsHtml(song: SongRow, pageUrl: string): string {
  const title = normalizeMetaText(song.title, 120) || SITE_NAME
  const docTitle = `${title} — ${SITE_NAME}`
  const description =
    normalizeMetaText(song.description, 200) || `Listen to ${title} on ${SITE_NAME}.`
  const coverVersion = getCoverVersion(song)
  const hasCustomCover = coverVersion !== null
  const coverUrl = hasCustomCover
    ? `${PUBLIC_SITE_ORIGIN}/api/songs/${encodeURIComponent(song.id)}/cover?v=${coverVersion}`
    : DEFAULT_OG_IMAGE_URL
  const imageAlt = hasCustomCover ? title : DEFAULT_OG_IMAGE_ALT

  const safeDocTitle = escapeHtml(docTitle)
  const safeTitle = escapeHtml(title)
  const safeDescription = escapeHtml(description)
  const safePageUrl = escapeHtml(pageUrl)
  const safeCoverUrl = escapeHtml(coverUrl)
  const safeImageAlt = escapeHtml(imageAlt)
  const safeSiteName = escapeHtml(SITE_NAME)

  const lines = [
    `<title>${safeDocTitle}</title>`,
    `<meta name="description" content="${safeDescription}" />`,
    `<meta property="og:site_name" content="${safeSiteName}" />`,
    `<meta property="og:type" content="music.song" />`,
    `<meta property="og:title" content="${safeTitle}" />`,
    `<meta property="og:description" content="${safeDescription}" />`,
    `<meta property="og:url" content="${safePageUrl}" />`,
    `<meta property="og:image" content="${safeCoverUrl}" />`,
  ]
  if (!hasCustomCover) {
    lines.push(
      '<meta property="og:image:type" content="image/jpeg" />',
      '<meta property="og:image:width" content="1200" />',
      '<meta property="og:image:height" content="630" />',
    )
  }
  lines.push(
    `<meta property="og:image:alt" content="${safeImageAlt}" />`,
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${safeTitle}" />`,
    `<meta name="twitter:description" content="${safeDescription}" />`,
    `<meta name="twitter:image" content="${safeCoverUrl}" />`,
    `<meta name="twitter:image:alt" content="${safeImageAlt}" />`,
  )
  return lines.join('\n    ')
}

async function handleSongPageHtml(
  request: Request,
  env: WorkerEnv,
  rawSongId: string | null,
): Promise<Response> {
  const reqUrl = new URL(request.url)
  const assetUrl = new URL('/', reqUrl.origin)
  const baseResponse = await env.ASSETS.fetch(
    new Request(assetUrl.toString(), {
      method: 'GET',
      headers: { accept: 'text/html' },
    }),
  )

  const contentType = baseResponse.headers.get('content-type') ?? ''
  if (!baseResponse.ok || !contentType.includes('text/html')) {
    return baseResponse
  }

  let song: SongRow | null = null
  if (rawSongId !== null) {
    const id = decodeId(rawSongId)
    if (id) {
      try {
        // Strictly public lookup: hidden or deleted songs never leak details into HTML meta tags.
        song = await querySongById(env, id, false)
      } catch (err: unknown) {
        logServerError('d1_query_error', {
          route: 'song_og',
          songId: id,
          errorName: err instanceof Error ? err.name : 'Unknown',
        })
        song = null
      }
    }
  }

  const headers = new Headers(baseResponse.headers)
  headers.delete('content-length')
  headers.delete('etag')
  headers.set('content-type', 'text/html; charset=utf-8')
  headers.set('x-content-type-options', 'nosniff')
  headers.set('cache-control', song ? 'no-cache' : 'no-store')

  if (!song) {
    // Return unmodified index.html with only the generic site tags.
    return new Response(request.method === 'HEAD' ? null : baseResponse.body, {
      status: 200,
      headers,
    })
  }

  const viewSuffix = reqUrl.searchParams.get('view') === 'player' ? '?view=player' : ''
  const pageUrl = `${PUBLIC_SITE_ORIGIN}/song/${encodeURIComponent(song.id)}${viewSuffix}`
  const metaHtml = buildSongMetaTagsHtml(song, pageUrl)

  const rewritten = new HTMLRewriter()
    .on('title', {
      element(el) {
        el.remove()
      },
    })
    .on('meta[name="description"]', {
      element(el) {
        el.remove()
      },
    })
    .on('meta[property^="og:"]', {
      element(el) {
        el.remove()
      },
    })
    .on('meta[name^="twitter:"]', {
      element(el) {
        el.remove()
      },
    })
    .on('head', {
      element(el) {
        el.append(`    ${metaHtml}\n  `, { html: true })
      },
    })
    .transform(baseResponse)

  if (request.method === 'HEAD') {
    await rewritten.body?.cancel()
    return new Response(null, { status: 200, headers })
  }

  return new Response(rewritten.body, { status: 200, headers })
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    const { pathname } = url
    const method = request.method
    const isRead = method === 'GET' || method === 'HEAD'

    if (pathname === '/api/health' && method === 'GET') {
      return handleHealth(env)
    }

    // Admin auth routes
    if (pathname === '/api/admin/session' && method === 'GET') {
      return handleSession(request, env)
    }
    if (pathname === '/api/admin/login' && method === 'POST') {
      return handleLogin(request, env)
    }
    if (pathname === '/api/admin/logout' && method === 'POST') {
      return handleLogout(request)
    }

    // All remaining /api/admin/* routes require verified Origin + session
    if (pathname === '/api/admin' || pathname.startsWith('/api/admin/')) {
      const authError = await requireAdmin(request, env)
      if (authError) {
        return authError
      }

      if (pathname === '/api/admin/stats' && method === 'GET') {
        return handleGetAdminStats(env)
      }

      if (pathname === '/api/admin/songs' && method === 'GET') {
        return handleListSongs(env, true)
      }

      const adminSongMatch = /^\/api\/admin\/songs\/([^/]+)$/.exec(pathname)
      if (adminSongMatch) {
        if (method === 'GET') {
          return handleGetSong(env, adminSongMatch[1], true)
        }
        if (method === 'PATCH') {
          return handleUpdateSong(request, env, adminSongMatch[1])
        }
        if (method === 'DELETE') {
          return handleDeleteSong(env, adminSongMatch[1])
        }
      }

      const adminCoverMatch = /^\/api\/admin\/songs\/([^/]+)\/cover$/.exec(pathname)
      if (adminCoverMatch && method === 'PUT') {
        return handleReplaceSongCover(request, env, adminCoverMatch[1])
      }

      if (pathname === '/api/admin/uploads' && method === 'POST') {
        return handleCreateUpload(request, env)
      }

      const uploadAudioMatch = /^\/api\/admin\/uploads\/([^/]+)\/audio$/.exec(pathname)
      if (uploadAudioMatch && method === 'PUT') {
        return handleUploadAudioStream(request, env, uploadAudioMatch[1])
      }

      const uploadCoverMatch = /^\/api\/admin\/uploads\/([^/]+)\/cover$/.exec(pathname)
      if (uploadCoverMatch && method === 'PUT') {
        return handleUploadCoverStream(request, env, uploadCoverMatch[1])
      }

      const uploadCompleteMatch = /^\/api\/admin\/uploads\/([^/]+)\/complete$/.exec(pathname)
      if (uploadCompleteMatch && method === 'POST') {
        return handleCompleteUpload(env, uploadCompleteMatch[1])
      }

      const uploadMatch = /^\/api\/admin\/uploads\/([^/]+)$/.exec(pathname)
      if (uploadMatch && method === 'DELETE') {
        return handleAbortUpload(env, uploadMatch[1])
      }

      return jsonResponse({ error: 'Not found' }, 404)
    }

    if (pathname === '/api/stats/listen' && method === 'POST') {
      return handleRecordListen(request, env)
    }

    // Public routes (strictly hide hidden songs unless authenticated admin previews audio/cover/download)
    if (pathname === '/api/songs' && method === 'GET') {
      return handleListSongs(env, false)
    }

    const songMatch = /^\/api\/songs\/([^/]+)$/.exec(pathname)
    if (songMatch && method === 'GET') {
      return handleGetSong(env, songMatch[1], false)
    }

    const audioMatch = /^\/api\/songs\/([^/]+)\/audio$/.exec(pathname)
    if (audioMatch && isRead) {
      return handleStreamAudio(request, env, audioMatch[1])
    }

    const coverMatch = /^\/api\/songs\/([^/]+)\/cover$/.exec(pathname)
    if (coverMatch && isRead) {
      return handleStreamCover(request, env, coverMatch[1], ctx)
    }

    const downloadMatch = /^\/api\/songs\/([^/]+)\/download$/.exec(pathname)
    if (downloadMatch && method === 'GET') {
      return handleDownloadSong(request, env, downloadMatch[1])
    }

    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return jsonResponse({ error: 'Not found' }, 404)
    }

    if (pathname === '/song' || pathname.startsWith('/song/')) {
      if (!isRead) {
        return new Response('Method not allowed', { status: 405 })
      }
      const songPageMatch = /^\/song\/([^/]+)\/?$/.exec(pathname)
      return handleSongPageHtml(request, env, songPageMatch ? songPageMatch[1] : null)
    }

    return env.ASSETS.fetch(request)
  },
} satisfies ExportedHandler<WorkerEnv>
