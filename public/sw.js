// Audio-only Service Worker for SongReviewWeb.
// Kill switch: set SW_DISABLED = true (or build with VITE_DISABLE_AUDIO_SW=true)
// to unregister this worker and clear cached audio on the next deploy.
const SW_DISABLED = false

const AUDIO_CACHE_NAME = 'srw-audio-v1'
const META_CACHE_NAME = 'srw-audio-meta-v1'
const META_KEY = '/__srw_audio_lru__'
const MAX_CACHE_BYTES = 200 * 1024 * 1024 // 200 MB
const MAX_SINGLE_FILE_BYTES = 95 * 1024 * 1024 // Matches server audio limit
const VISIBILITY_TIMEOUT_MS = 1500
const VISIBILITY_TTL_MS = 30 * 1000
const PROGRESS_THROTTLE_MS = 220

const ALLOWED_AUDIO_TYPES = new Set([
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/vnd.wave',
  'audio/flac',
  'audio/x-flac',
])

const AUDIO_PATH_RE = /^\/api\/songs\/([^/]+)\/audio$/

/** @type {Map<string, InFlightDownload>} */
const inFlightDownloads = new Map()
/** @type {Map<string, number>} */
const verifiedAtByKey = new Map()
/** @type {Promise<void>} */
let metaQueue = Promise.resolve()

/**
 * @typedef {object} ByteSubscriber
 * @property {number} cursor
 * @property {number} endByte
 * @property {ReadableStreamDefaultController<Uint8Array>} controller
 * @property {boolean} closed
 */

/**
 * @typedef {object} InFlightDownload
 * @property {string} cacheKey
 * @property {string} songId
 * @property {AbortController} abortController
 * @property {Uint8Array[]} chunks
 * @property {number} bytesLoaded
 * @property {number | null} expectedLength
 * @property {string} contentType
 * @property {string} etag
 * @property {string} lastModified
 * @property {boolean} cacheable
 * @property {boolean} done
 * @property {Error | null} error
 * @property {number} lastProgressSentAt
 * @property {Set<ByteSubscriber>} subscribers
 */

function parseAudioTarget(rawUrl) {
  let url
  try {
    url = new URL(rawUrl)
  } catch {
    return null
  }
  if (url.origin !== self.location.origin) {
    return null
  }
  // Explicit bypass query param used when streaming directly after a playback error.
  if (url.searchParams.has('__nosw')) {
    return null
  }
  const match = AUDIO_PATH_RE.exec(url.pathname)
  if (!match) {
    return null
  }
  const version = url.searchParams.get('v')?.trim() ?? ''
  if (version.length === 0) {
    return null
  }
  let songId
  try {
    songId = decodeURIComponent(match[1])
  } catch {
    return null
  }
  if (!songId) {
    return null
  }
  const cacheKey = `${url.origin}${url.pathname}?v=${encodeURIComponent(version)}`
  return { url, songId, version, cacheKey }
}

function normalizeMime(raw) {
  return (raw ?? '').split(';')[0].trim().toLowerCase()
}

function parseStrictContentLength(raw) {
  if (!raw || !/^\d+$/.test(raw.trim())) {
    return null
  }
  const value = Number(raw.trim())
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

function isCacheableAudioResponse(response) {
  if (response.status !== 200) {
    return { ok: false, contentLength: null, contentType: '' }
  }
  const contentType = normalizeMime(response.headers.get('content-type'))
  if (!ALLOWED_AUDIO_TYPES.has(contentType)) {
    return { ok: false, contentLength: null, contentType }
  }
  const cacheControl = (response.headers.get('cache-control') ?? '').toLowerCase()
  if (cacheControl.includes('no-store') || cacheControl.includes('private')) {
    return { ok: false, contentLength: null, contentType }
  }
  const contentLength = parseStrictContentLength(response.headers.get('content-length'))
  if (contentLength === null || contentLength > MAX_SINGLE_FILE_BYTES) {
    return { ok: false, contentLength, contentType }
  }
  return { ok: true, contentLength, contentType }
}

/**
 * Parses a single HTTP Range header against a known total byte length.
 * Returns null if absent, 'unsupported' for multi-range/malformed headers,
 * or 'unsatisfiable' when out of bounds.
 */
function parseByteRange(rangeHeader, totalLength) {
  if (!rangeHeader) {
    return null
  }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim())
  if (!match) {
    return 'unsupported'
  }
  const [, rawStart, rawEnd] = match
  if (rawStart === '' && rawEnd === '') {
    return 'unsupported'
  }
  if (rawStart === '') {
    const suffix = Number(rawEnd)
    if (!Number.isSafeInteger(suffix) || suffix <= 0) {
      return 'unsatisfiable'
    }
    const start = Math.max(0, totalLength - suffix)
    return { start, end: totalLength - 1 }
  }
  const start = Number(rawStart)
  if (!Number.isSafeInteger(start) || start < 0 || start >= totalLength) {
    return 'unsatisfiable'
  }
  if (rawEnd === '') {
    return { start, end: totalLength - 1 }
  }
  const end = Math.min(totalLength - 1, Number(rawEnd))
  if (!Number.isSafeInteger(end) || end < start) {
    return 'unsatisfiable'
  }
  return { start, end }
}

function parseUnboundedRangeStart(rangeHeader) {
  if (!rangeHeader) {
    return null
  }
  const match = /^bytes=(\d+)-(\d*)$/i.exec(rangeHeader.trim())
  if (!match) {
    return null
  }
  const start = Number(match[1])
  if (!Number.isSafeInteger(start) || start < 0) {
    return null
  }
  const end = match[2] === '' ? null : Number(match[2])
  if (end !== null && (!Number.isSafeInteger(end) || end < start)) {
    return null
  }
  return { start, end }
}

function buildRangeHeaders(baseHeaders, contentType, start, end, totalLength) {
  const headers = new Headers({
    'content-type': contentType || 'application/octet-stream',
    'accept-ranges': 'bytes',
    'content-range': `bytes ${start}-${end}/${totalLength}`,
    'content-length': String(end - start + 1),
    'x-content-type-options': 'nosniff',
  })
  const etag = baseHeaders.get('etag')
  if (etag) {
    headers.set('etag', etag)
  }
  const lastModified = baseHeaders.get('last-modified')
  if (lastModified) {
    headers.set('last-modified', lastModified)
  }
  return headers
}

function runMetaTask(fn) {
  const next = metaQueue.then(fn, fn)
  metaQueue = next.catch(() => {})
  return next
}

async function readMetaMap() {
  const cache = await caches.open(META_CACHE_NAME)
  const resp = await cache.match(META_KEY)
  if (!resp) {
    return {}
  }
  try {
    const parsed = await resp.json()
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

async function writeMetaMap(meta) {
  const cache = await caches.open(META_CACHE_NAME)
  await cache.put(
    META_KEY,
    new Response(JSON.stringify(meta), {
      headers: { 'content-type': 'application/json' },
    }),
  )
}

async function clearAllAudioCaches() {
  await Promise.all([caches.delete(AUDIO_CACHE_NAME), caches.delete(META_CACHE_NAME)])
  verifiedAtByKey.clear()
}

async function notifyClients(message) {
  try {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of list) {
      client.postMessage(message)
    }
  } catch {
    // Ignore client notification errors.
  }
}

function postProgress(entry, cached, force = false) {
  const now = Date.now()
  if (!force && now - entry.lastProgressSentAt < PROGRESS_THROTTLE_MS) {
    return
  }
  entry.lastProgressSentAt = now
  void notifyClients({
    type: 'AUDIO_CACHE_PROGRESS',
    url: entry.cacheKey,
    songId: entry.songId,
    loadedBytes: entry.bytesLoaded,
    totalBytes: entry.expectedLength ?? 0,
    cached,
  })
}

async function reconcileMetadata() {
  await runMetaTask(async () => {
    const audioCache = await caches.open(AUDIO_CACHE_NAME)
    const keys = await audioCache.keys()
    const meta = await readMetaMap()
    const validKeySet = new Set()

    for (const req of keys) {
      const target = parseAudioTarget(req.url)
      if (!target) {
        await audioCache.delete(req)
        continue
      }
      const resp = await audioCache.match(req)
      if (!resp) {
        continue
      }
      const check = isCacheableAudioResponse(resp)
      if (!check.ok || check.contentLength === null) {
        await audioCache.delete(req)
        delete meta[req.url]
        continue
      }
      validKeySet.add(req.url)
      if (!meta[req.url] || meta[req.url].sizeBytes !== check.contentLength) {
        meta[req.url] = {
          songId: target.songId,
          sizeBytes: check.contentLength,
          lastAccessedAt: Date.now(),
        }
      }
    }

    for (const k of Object.keys(meta)) {
      if (!validKeySet.has(k)) {
        delete meta[k]
      }
    }

    await evictOverCap(audioCache, meta, null)
    await writeMetaMap(meta)
  })
}

async function evictOverCap(audioCache, meta, protectKey) {
  let totalBytes = 0
  const entries = Object.entries(meta)
  for (const [, info] of entries) {
    totalBytes += Number(info?.sizeBytes ?? 0)
  }
  if (totalBytes <= MAX_CACHE_BYTES) {
    return
  }

  entries.sort((a, b) => Number(a[1]?.lastAccessedAt ?? 0) - Number(b[1]?.lastAccessedAt ?? 0))
  for (const [key, info] of entries) {
    if (totalBytes <= MAX_CACHE_BYTES) {
      break
    }
    if (protectKey && key === protectKey) {
      continue
    }
    await audioCache.delete(key)
    verifiedAtByKey.delete(key)
    delete meta[key]
    totalBytes -= Number(info?.sizeBytes ?? 0)
  }
}

async function touchCacheEntry(cacheKey, songId, sizeBytes) {
  await runMetaTask(async () => {
    const meta = await readMetaMap()
    const existing = meta[cacheKey]
    meta[cacheKey] = {
      songId,
      sizeBytes: sizeBytes ?? existing?.sizeBytes ?? 0,
      lastAccessedAt: Date.now(),
    }
    await writeMetaMap(meta)
  })
}

async function evictCacheKey(cacheKey) {
  verifiedAtByKey.delete(cacheKey)
  await runMetaTask(async () => {
    const audioCache = await caches.open(AUDIO_CACHE_NAME)
    await audioCache.delete(cacheKey)
    const meta = await readMetaMap()
    if (cacheKey in meta) {
      delete meta[cacheKey]
      await writeMetaMap(meta)
    }
  })
}

async function evictSongEntries(songId, keepCacheKey = null) {
  const encodedId = encodeURIComponent(songId)
  const expectedPath = `/api/songs/${encodedId}/audio`
  await runMetaTask(async () => {
    const audioCache = await caches.open(AUDIO_CACHE_NAME)
    const keys = await audioCache.keys()
    const meta = await readMetaMap()
    let changed = false

    for (const req of keys) {
      const target = parseAudioTarget(req.url)
      const isMatch = target
        ? target.songId === songId
        : new URL(req.url).pathname === expectedPath
      if (!isMatch) {
        continue
      }
      if (keepCacheKey && req.url === keepCacheKey) {
        continue
      }
      await audioCache.delete(req)
      verifiedAtByKey.delete(req.url)
      if (req.url in meta) {
        delete meta[req.url]
        changed = true
      }
    }

    if (changed) {
      await writeMetaMap(meta)
    }
  })
}

async function syncCachedVersions(songs) {
  if (!Array.isArray(songs)) {
    return
  }
  const activeUrlBySongId = new Map()
  for (const item of songs) {
    if (!item || typeof item.id !== 'string' || typeof item.audioUrl !== 'string') {
      continue
    }
    const target = parseAudioTarget(new URL(item.audioUrl, self.location.origin).toString())
    if (target) {
      activeUrlBySongId.set(item.id, target.cacheKey)
    }
  }

  await runMetaTask(async () => {
    const audioCache = await caches.open(AUDIO_CACHE_NAME)
    const keys = await audioCache.keys()
    const meta = await readMetaMap()
    let changed = false

    for (const req of keys) {
      const target = parseAudioTarget(req.url)
      if (!target) {
        await audioCache.delete(req)
        if (req.url in meta) {
          delete meta[req.url]
          changed = true
        }
        continue
      }
      const expectedKey = activeUrlBySongId.get(target.songId)
      if (!expectedKey || expectedKey !== req.url) {
        await audioCache.delete(req)
        verifiedAtByKey.delete(req.url)
        if (req.url in meta) {
          delete meta[req.url]
          changed = true
        }
      }
    }

    if (changed) {
      await writeMetaMap(meta)
    }
  })
}

function isQuotaError(err) {
  return err instanceof DOMException && err.name === 'QuotaExceededError'
}

async function commitCompletedAudio(entry) {
  if (
    !entry.cacheable ||
    entry.expectedLength === null ||
    entry.bytesLoaded !== entry.expectedLength
  ) {
    return false
  }
  const blob = new Blob(entry.chunks, { type: entry.contentType })
  if (blob.size !== entry.expectedLength) {
    return false
  }

  const headers = new Headers({
    'content-type': entry.contentType,
    'content-length': String(entry.expectedLength),
    'accept-ranges': 'bytes',
    'cache-control': 'public, max-age=3600, must-revalidate',
    'x-content-type-options': 'nosniff',
  })
  if (entry.etag) {
    headers.set('etag', entry.etag)
  }
  if (entry.lastModified) {
    headers.set('last-modified', entry.lastModified)
  }

  const cachedResponse = new Response(blob, { status: 200, headers })

  return runMetaTask(async () => {
    const audioCache = await caches.open(AUDIO_CACHE_NAME)
    const meta = await readMetaMap()
    const newEntrySize = entry.expectedLength

    // Pre-evict oldest entries so we stay within the 200 MB cap.
    meta[entry.cacheKey] = {
      songId: entry.songId,
      sizeBytes: newEntrySize,
      lastAccessedAt: Date.now(),
    }
    await evictOverCap(audioCache, meta, entry.cacheKey)

    try {
      await audioCache.put(entry.cacheKey, cachedResponse)
    } catch (err) {
      if (isQuotaError(err)) {
        // Free oldest entries aggressively and retry once.
        const sorted = Object.entries(meta)
          .filter(([key]) => key !== entry.cacheKey)
          .sort((a, b) => Number(a[1]?.lastAccessedAt ?? 0) - Number(b[1]?.lastAccessedAt ?? 0))
        for (const [oldKey] of sorted) {
          await audioCache.delete(oldKey)
          verifiedAtByKey.delete(oldKey)
          delete meta[oldKey]
        }
        try {
          await audioCache.put(entry.cacheKey, cachedResponse)
        } catch {
          delete meta[entry.cacheKey]
          await writeMetaMap(meta)
          return false
        }
      } else {
        delete meta[entry.cacheKey]
        await writeMetaMap(meta)
        return false
      }
    }

    verifiedAtByKey.set(entry.cacheKey, Date.now())
    await writeMetaMap(meta)
    return true
  })
}

function flushSubscriberFromChunks(entry, sub) {
  if (sub.closed) {
    return
  }
  let offset = 0
  for (let i = 0; i < entry.chunks.length; i += 1) {
    const chunk = entry.chunks[i]
    const chunkEnd = offset + chunk.byteLength
    if (chunkEnd <= sub.cursor) {
      offset = chunkEnd
      continue
    }
    const localStart = sub.cursor - offset
    const maxWanted = sub.endByte >= 0 ? sub.endByte - offset + 1 : chunk.byteLength
    const localEnd = Math.min(chunk.byteLength, maxWanted)
    if (localEnd > localStart) {
      try {
        sub.controller.enqueue(chunk.slice(localStart, localEnd))
      } catch {
        sub.closed = true
        entry.subscribers.delete(sub)
        return
      }
      sub.cursor = offset + localEnd
    }
    if (sub.endByte >= 0 && sub.cursor > sub.endByte) {
      sub.closed = true
      entry.subscribers.delete(sub)
      try {
        sub.controller.close()
      } catch {
        // Ignore already-closed stream.
      }
      return
    }
    offset = chunkEnd
  }

  if (entry.done && !sub.closed) {
    sub.closed = true
    entry.subscribers.delete(sub)
    try {
      if (entry.error) {
        sub.controller.error(entry.error)
      } else {
        sub.controller.close()
      }
    } catch {
      // Ignore already-closed stream.
    }
  }
}

function createSubscriberResponse(entry, rangeHeader) {
  const total = entry.expectedLength
  const baseHeaders = new Headers()
  if (entry.etag) {
    baseHeaders.set('etag', entry.etag)
  }
  if (entry.lastModified) {
    baseHeaders.set('last-modified', entry.lastModified)
  }

  let status = 200
  let start = 0
  let end = -1
  let headers

  if (rangeHeader && total !== null) {
    const parsed = parseByteRange(rangeHeader, total)
    if (parsed === 'unsatisfiable') {
      return new Response(null, {
        status: 416,
        headers: {
          'accept-ranges': 'bytes',
          'content-range': `bytes */${total}`,
        },
      })
    }
    if (parsed && parsed !== 'unsupported') {
      status = 206
      start = parsed.start
      end = parsed.end
      headers = buildRangeHeaders(baseHeaders, entry.contentType, start, end, total)
    }
  }

  if (!headers) {
    headers = new Headers({
      'content-type': entry.contentType || 'application/octet-stream',
      'accept-ranges': 'bytes',
      'x-content-type-options': 'nosniff',
    })
    if (total !== null) {
      headers.set('content-length', String(total))
    }
    if (entry.etag) {
      headers.set('etag', entry.etag)
    }
    if (entry.lastModified) {
      headers.set('last-modified', entry.lastModified)
    }
  }

  /** @type {ByteSubscriber | null} */
  let subscriber = null
  const stream = new ReadableStream({
    start(controller) {
      subscriber = {
        cursor: start,
        endByte: end,
        controller,
        closed: false,
      }
      entry.subscribers.add(subscriber)
      flushSubscriberFromChunks(entry, subscriber)
    },
    cancel() {
      if (subscriber) {
        subscriber.closed = true
        entry.subscribers.delete(subscriber)
      }
    },
  })

  return new Response(stream, { status, headers })
}

function abortOtherInFlight(activeKey) {
  for (const [key, entry] of inFlightDownloads.entries()) {
    if (key !== activeKey && !entry.done) {
      entry.abortController.abort()
      inFlightDownloads.delete(key)
    }
  }
}

async function pumpUpstreamToEntry(entry, upstreamResponse) {
  const reader = upstreamResponse.body?.getReader()
  if (!reader) {
    entry.done = true
    entry.error = new Error('Missing audio stream body')
    for (const sub of [...entry.subscribers]) {
      flushSubscriberFromChunks(entry, sub)
    }
    inFlightDownloads.delete(entry.cacheKey)
    return
  }

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) {
        break
      }
      if (!value || value.byteLength === 0) {
        continue
      }
      entry.bytesLoaded += value.byteLength
      // Guard against oversized/misreported responses so RAM stays bounded.
      if (
        (entry.expectedLength !== null && entry.bytesLoaded > entry.expectedLength) ||
        entry.bytesLoaded > MAX_SINGLE_FILE_BYTES
      ) {
        entry.cacheable = false
        entry.abortController.abort()
        break
      }
      entry.chunks.push(value)
      for (const sub of [...entry.subscribers]) {
        flushSubscriberFromChunks(entry, sub)
      }
      postProgress(entry, false, false)
    }

    entry.done = true
    for (const sub of [...entry.subscribers]) {
      flushSubscriberFromChunks(entry, sub)
    }

    // Only commit when download finished cleanly and size matches Content-Length.
    const saved = await commitCompletedAudio(entry)
    if (saved) {
      postProgress(entry, true, true)
    }
  } catch (err) {
    entry.done = true
    entry.error = err instanceof Error ? err : new Error('Audio stream failed')
    for (const sub of [...entry.subscribers]) {
      flushSubscriberFromChunks(entry, sub)
    }
  } finally {
    entry.chunks = []
    inFlightDownloads.delete(entry.cacheKey)
  }
}

async function serveFromCachedResponse(cachedResponse, request, target, event) {
  const contentType = normalizeMime(cachedResponse.headers.get('content-type'))
  const totalLength = parseStrictContentLength(cachedResponse.headers.get('content-length'))
  if (!totalLength) {
    await evictCacheKey(target.cacheKey)
    return fetch(request)
  }

  event.waitUntil(touchCacheEntry(target.cacheKey, target.songId, totalLength))

  const rangeHeader = request.headers.get('range')
  if (!rangeHeader) {
    return cachedResponse
  }
  const parsed = parseByteRange(rangeHeader, totalLength)
  if (parsed === 'unsupported') {
    return fetch(request)
  }
  if (parsed === 'unsatisfiable') {
    return new Response(null, {
      status: 416,
      headers: {
        'accept-ranges': 'bytes',
        'content-range': `bytes */${totalLength}`,
      },
    })
  }

  const blob = await cachedResponse.blob()
  if (blob.size !== totalLength) {
    await evictCacheKey(target.cacheKey)
    return fetch(request)
  }

  const slice = blob.slice(parsed.start, parsed.end + 1, contentType)
  const headers = buildRangeHeaders(
    cachedResponse.headers,
    contentType,
    parsed.start,
    parsed.end,
    totalLength,
  )
  return new Response(slice, { status: 206, headers })
}

async function runVisibilityCheck(target, cachedEtag) {
  const headers = new Headers({ accept: 'audio/*' })
  if (cachedEtag) {
    headers.set('if-none-match', cachedEtag)
  }
  const resp = await fetch(target.cacheKey, {
    method: 'GET',
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
  })
  return resp
}

async function handleCachedAudioRequest(cachedResponse, request, target, event) {
  const lastVerified = verifiedAtByKey.get(target.cacheKey) ?? 0
  const isFresh = Date.now() - lastVerified < VISIBILITY_TTL_MS

  if (isFresh || !self.navigator.onLine) {
    return serveFromCachedResponse(cachedResponse, request, target, event)
  }

  const cachedEtag = cachedResponse.headers.get('etag') ?? ''
  const checkPromise = runVisibilityCheck(target, cachedEtag)
  let timedOut = false

  const outcome = await Promise.race([
    checkPromise.then(
      (resp) => ({ kind: 'response', resp }),
      () => ({ kind: 'offline', resp: null }),
    ),
    new Promise((resolve) => {
      setTimeout(() => {
        timedOut = true
        resolve({ kind: 'timeout', resp: null })
      }, VISIBILITY_TIMEOUT_MS)
    }),
  ])

  if (timedOut || outcome.kind === 'timeout') {
    // Serve from cache immediately at 1.5s and finish visibility verification in the background.
    event.waitUntil(
      checkPromise
        .then(async (resp) => {
          if (resp.status === 304) {
            verifiedAtByKey.set(target.cacheKey, Date.now())
            return
          }
          if (resp.status === 404) {
            await evictSongEntries(target.songId)
            await notifyClients({
              type: 'AUDIO_CACHE_EVICTED',
              songId: target.songId,
              url: target.cacheKey,
              reason: 'unavailable',
            })
            return
          }
          if (resp.ok) {
            resp.body?.cancel().catch(() => {})
            await evictCacheKey(target.cacheKey)
            await notifyClients({
              type: 'AUDIO_CACHE_EVICTED',
              songId: target.songId,
              url: target.cacheKey,
              reason: 'replaced',
            })
          }
        })
        .catch(() => {}),
    )
    return serveFromCachedResponse(cachedResponse, request, target, event)
  }

  if (outcome.kind === 'offline') {
    return serveFromCachedResponse(cachedResponse, request, target, event)
  }

  const checkResp = outcome.resp
  if (checkResp.status === 304) {
    verifiedAtByKey.set(target.cacheKey, Date.now())
    return serveFromCachedResponse(cachedResponse, request, target, event)
  }

  if (checkResp.status === 404) {
    await evictSongEntries(target.songId)
    await notifyClients({
      type: 'AUDIO_CACHE_EVICTED',
      songId: target.songId,
      url: target.cacheKey,
      reason: 'unavailable',
    })
    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      },
    })
  }

  if (checkResp.ok) {
    // Version mismatch / file replaced: evict old copy and fall back to fresh network response.
    checkResp.body?.cancel().catch(() => {})
    await evictCacheKey(target.cacheKey)
    return fetch(request)
  }

  return serveFromCachedResponse(cachedResponse, request, target, event)
}

async function handleAudioFetch(event, target) {
  const { request } = event
  const rangeHeader = request.headers.get('range')

  try {
    const audioCache = await caches.open(AUDIO_CACHE_NAME)
    const cachedResponse = await audioCache.match(target.cacheKey)
    if (cachedResponse) {
      return await handleCachedAudioRequest(cachedResponse, request, target, event)
    }

    // Reuse an active download when requesting from byte 0 or already-downloaded bytes.
    const existing = inFlightDownloads.get(target.cacheKey)
    if (existing && !existing.done) {
      const rangeInfo = parseUnboundedRangeStart(rangeHeader)
      const startByte = rangeInfo ? rangeInfo.start : 0
      if (startByte === 0 || startByte < existing.bytesLoaded) {
        return createSubscriberResponse(existing, rangeHeader)
      }
      // Seeking past what has downloaded so far: use a normal Range request immediately.
      return fetch(request)
    }

    // Seeking directly past byte 0 on an uncached song: use a normal Range request immediately
    // instead of starting a full download from byte 0.
    const requestedRange = parseUnboundedRangeStart(rangeHeader)
    if (requestedRange && requestedRange.start > 0) {
      return fetch(request)
    }

    // Start ONE full GET without Range so playback starts immediately on the first chunk
    // while the same stream saves the verified full file into Cache Storage.
    abortOtherInFlight(target.cacheKey)
    const abortController = new AbortController()
    const upstream = await fetch(target.cacheKey, {
      method: 'GET',
      credentials: 'same-origin',
      signal: abortController.signal,
    })

    const cacheCheck = isCacheableAudioResponse(upstream)
    if (!cacheCheck.ok) {
      // Non-cacheable (hidden preview, 404, missing Content-Length, etc.): stream straight through.
      if (rangeHeader) {
        upstream.body?.cancel().catch(() => {})
        return fetch(request)
      }
      return upstream
    }

    // Evict any older versions of this song before storing the new one.
    event.waitUntil(evictSongEntries(target.songId, target.cacheKey))

    const entry = {
      cacheKey: target.cacheKey,
      songId: target.songId,
      abortController,
      chunks: [],
      bytesLoaded: 0,
      expectedLength: cacheCheck.contentLength,
      contentType: cacheCheck.contentType,
      etag: upstream.headers.get('etag') ?? '',
      lastModified: upstream.headers.get('last-modified') ?? '',
      cacheable: true,
      done: false,
      error: null,
      lastProgressSentAt: 0,
      subscribers: new Set(),
    }

    inFlightDownloads.set(target.cacheKey, entry)
    event.waitUntil(pumpUpstreamToEntry(entry, upstream))
    return createSubscriberResponse(entry, rangeHeader)
  } catch {
    return fetch(request)
  }
}

self.addEventListener('install', (event) => {
  if (SW_DISABLED) {
    event.waitUntil(
      clearAllAudioCaches()
        .then(() => self.registration.unregister())
        .catch(() => {}),
    )
    return
  }
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  if (SW_DISABLED) {
    event.waitUntil(
      clearAllAudioCaches()
        .then(() => self.registration.unregister())
        .catch(() => {}),
    )
    return
  }
  event.waitUntil(Promise.all([self.clients.claim(), reconcileMetadata()]))
})

self.addEventListener('fetch', (event) => {
  if (SW_DISABLED) {
    return
  }
  if (event.request.method !== 'GET') {
    return
  }
  const target = parseAudioTarget(event.request.url)
  if (!target) {
    return
  }
  event.respondWith(handleAudioFetch(event, target))
})

self.addEventListener('message', (event) => {
  const data = event.data
  if (!data || typeof data !== 'object') {
    return
  }
  if (data.type === 'CACHE_DELETE_SONG' && typeof data.songId === 'string') {
    event.waitUntil(evictSongEntries(data.songId))
    return
  }
  if (data.type === 'CACHE_SYNC_SONGS' && Array.isArray(data.songs)) {
    event.waitUntil(syncCachedVersions(data.songs))
    return
  }
  if (data.type === 'CACHE_CLEAR_ALL') {
    event.waitUntil(clearAllAudioCaches())
  }
})
