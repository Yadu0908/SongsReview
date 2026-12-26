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

interface SongRow {
  id: string
  title: string
  description: string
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
}

interface HealthPayload {
  ok: boolean
  d1: boolean
  storage: boolean
}

const SONG_SELECT = `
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

function toSongDto(row: SongRow, includeHiddenField: boolean): SongDto {
  const encodedId = encodeURIComponent(row.id)
  const hasCustomCover = typeof row.cover_key === 'string' && row.cover_key.trim().length > 0
  const dto: SongDto = {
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
  if (includeHiddenField) {
    dto.hidden = row.hidden === 1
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
  const result = await env.DB.prepare(`${SONG_SELECT} ${where} ORDER BY s.created_at DESC`).all<SongRow>()
  return result.results
}

async function querySongById(
  env: WorkerEnv,
  id: string,
  includeHidden: boolean,
): Promise<SongRow | null> {
  const where = includeHidden ? 'WHERE s.id = ?' : 'WHERE s.id = ? AND s.hidden = 0'
  const row = await env.DB.prepare(`${SONG_SELECT} ${where} LIMIT 1`).bind(id).first<SongRow>()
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
    const row = await querySongById(env, id, isAdminRoute)
    if (!row) {
      return jsonResponse({ error: 'Not found' }, 404)
    }
    return jsonResponse(
      toSongDto(row, isAdminRoute),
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
  const cacheControl = row.hidden === 1 ? 'private, no-store' : 'public, max-age=300'
  return streamFromB2(
    request,
    env,
    row.audio_key,
    getAudioContentType(row.format),
    cacheControl,
    undefined,
    true,
    { route: 'audio', songId: id },
  )
}

async function handleStreamCover(request: Request, env: WorkerEnv, rawId: string): Promise<Response> {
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

  const upstreamMethod = request.method === 'HEAD' ? 'HEAD' : 'GET'
  let upstream: Response
  try {
    upstream = await fetchB2Object(env, row.cover_key, {
      method: upstreamMethod,
      ifNoneMatch: request.headers.get('if-none-match'),
    })
  } catch (err: unknown) {
    logServerError('b2_fetch_throw', {
      route: 'cover',
      songId: id,
      errorName: err instanceof Error ? err.name : 'Unknown',
    })
    return jsonResponse({ error: 'Failed to fetch cover' }, 502)
  }

  const cacheControl = row.hidden === 1 ? 'private, no-store' : 'public, max-age=300'
  if (upstream.status === 404) {
    logServerError('b2_object_missing', { route: 'cover', songId: id, status: 404 })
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
  const body = await readJsonBody(request, 16_384)
  if (!body) {
    return jsonResponse({ error: 'Invalid upload request.' }, 400)
  }

  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const description = typeof body.description === 'string' ? body.description.trim() : ''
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
         id, title, description, allow_download,
         audio_key, audio_format, audio_size_bytes, duration, audio_uploaded,
         cover_key, cover_size_bytes, cover_content_type, cover_uploaded,
         created_at, expires_at_ms
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 0, ?, ?)`,
    )
      .bind(
        uploadId,
        title,
        description,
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
        `INSERT INTO songs (id, title, description, cover_key, cover_size_bytes, hidden, allow_download, created_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
      ).bind(
        pending.id,
        pending.title,
        pending.description,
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

    const created = await querySongById(env, pending.id, true)
    if (!created) {
      return jsonResponse({ error: 'Song saved but could not be loaded.' }, 500)
    }
    return jsonResponse(toSongDto(created, true), 201)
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
  const body = await readJsonBody(request, 16_384)
  if (!body) {
    return jsonResponse({ error: 'Invalid update request.' }, 400)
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
       SET title = ?, description = ?, hidden = ?, allow_download = ?, cover_key = ?, cover_size_bytes = ?
       WHERE id = ?`,
    )
      .bind(nextTitle, nextDescription, nextHidden, nextAllowDownload, nextCoverKey, nextCoverSize, id)
      .run()

    if (removeCover && existing.cover_key) {
      await deleteB2Object(env, existing.cover_key).catch(() => false)
    }

    const updated = await querySongById(env, id, true)
    if (!updated) {
      return jsonResponse({ error: 'Not found' }, 404)
    }
    return jsonResponse(toSongDto(updated, true), 200)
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

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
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
} satisfies ExportedHandler<WorkerEnv>
