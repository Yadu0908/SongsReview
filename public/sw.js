// Audio-only Service Worker for SongReviewWeb.
// Kill switch: set SW_DISABLED = true (or build with VITE_DISABLE_AUDIO_SW=true)
// to unregister this worker and clear cached audio on the next deploy.
const SW_DISABLED = false

const AUDIO_CACHE_NAME = 'srw-audio-v1'
const META_CACHE_NAME = 'srw-audio-meta-v1'
const META_KEY = '/__srw_audio_lru__'
const IDB_NAME = 'srw-audio-chunks-v1'
const IDB_VERSION = 1
const IDB_CHUNKS_STORE = 'chunks'
const IDB_META_STORE = 'meta'

const CHUNK_SIZE = 512 * 1024 // 512 KB fixed chunks for O(1) seeking & resume
const MAX_HOT_CHUNKS = 8 // ~4 MB hot RAM window per active download when IDB works
const MAX_CACHE_BYTES = 200 * 1024 * 1024 // 200 MB combined (complete + partial)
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

/** @type {Map<string, DownloadEntry>} */
const inFlightDownloads = new Map()
/** @type {Map<string, number>} */
const verifiedAtByKey = new Map()
/** @type {Promise<void>} */
let metaQueue = Promise.resolve()
/** @type {Promise<IDBDatabase | null> | null} */
let idbPromise = null
/** @type {Promise<void>} */
let idbWriteQueue = Promise.resolve()
let idbDisabled = false
let idbWarned = false

function warnIdbOnce(label, err) {
  if (idbWarned) {
    return
  }
  idbWarned = true
  try {
    console.warn(`[srw-sw] ${label}:`, err)
  } catch {
    // Ignore console errors.
  }
}

function runIdbWrite(fn) {
  const next = idbWriteQueue.then(fn, fn)
  idbWriteQueue = next.catch(() => {})
  return next
}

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

function parseContentRange(raw) {
  if (!raw) {
    return null
  }
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+)$/i.exec(raw.trim())
  if (!match) {
    return null
  }
  const start = Number(match[1])
  const end = Number(match[2])
  const total = Number(match[3])
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    !Number.isSafeInteger(total) ||
    start < 0 ||
    end < start ||
    end >= total ||
    total <= 0
  ) {
    return null
  }
  return { start, end, total }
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

function expectedChunkLength(chunkIdx, totalLength) {
  const start = chunkIdx * CHUNK_SIZE
  if (start >= totalLength) {
    return 0
  }
  return Math.min(CHUNK_SIZE, totalLength - start)
}

function computeContiguousBytes(presentSet, totalLength) {
  const totalChunks = Math.ceil(totalLength / CHUNK_SIZE)
  let i = 0
  while (i < totalChunks && presentSet.has(i)) {
    i += 1
  }
  return Math.min(totalLength, i * CHUNK_SIZE)
}

function computeStoredBytes(presentSet, totalLength) {
  let bytes = 0
  for (const idx of presentSet) {
    bytes += expectedChunkLength(idx, totalLength)
  }
  return bytes
}

function flattenBytes(parts, totalLength) {
  if (parts.length === 1 && parts[0].byteLength === totalLength) {
    return parts[0]
  }
  const out = new Uint8Array(totalLength)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.byteLength
  }
  return out
}

// --- Non-blocking IndexedDB chunk store helpers ---

function openChunkDb() {
  if (idbDisabled || typeof indexedDB === 'undefined') {
    return Promise.resolve(null)
  }
  if (idbPromise) {
    return idbPromise
  }
  idbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(IDB_CHUNKS_STORE)) {
          db.createObjectStore(IDB_CHUNKS_STORE)
        }
        if (!db.objectStoreNames.contains(IDB_META_STORE)) {
          db.createObjectStore(IDB_META_STORE, { keyPath: 'cacheKey' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => {
        warnIdbOnce('IndexedDB open error', req.error)
        idbDisabled = true
        idbPromise = null
        resolve(null)
      }
      req.onblocked = () => {
        warnIdbOnce('IndexedDB open blocked', 'blocked by another tab')
        resolve(null)
      }
    } catch (err) {
      warnIdbOnce('IndexedDB open exception', err)
      idbDisabled = true
      idbPromise = null
      resolve(null)
    }
  })
  return idbPromise
}

function idbReq(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'))
  })
}

async function idbGetMeta(cacheKey) {
  const db = await openChunkDb()
  if (!db) {
    return null
  }
  try {
    const tx = db.transaction(IDB_META_STORE, 'readonly')
    const meta = await idbReq(tx.objectStore(IDB_META_STORE).get(cacheKey))
    if (!meta || typeof meta !== 'object') {
      return null
    }
    return meta
  } catch {
    return null
  }
}

async function idbGetAllMeta() {
  const db = await openChunkDb()
  if (!db) {
    return []
  }
  try {
    const tx = db.transaction(IDB_META_STORE, 'readonly')
    const list = await idbReq(tx.objectStore(IDB_META_STORE).getAll())
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

async function idbPutChunk(cacheKey, chunkIdx, bytes, metaRecord) {
  return runIdbWrite(async () => {
    const db = await openChunkDb()
    if (!db) {
      return false
    }
    try {
      const tx = db.transaction([IDB_CHUNKS_STORE, IDB_META_STORE], 'readwrite')
      const copy = bytes.slice().buffer
      tx.objectStore(IDB_CHUNKS_STORE).put(copy, [cacheKey, chunkIdx])
      tx.objectStore(IDB_META_STORE).put(metaRecord)
      await new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'))
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'))
      })
      return true
    } catch (err) {
      warnIdbOnce('IndexedDB chunk write failed', err)
      return false
    }
  })
}

async function idbPutMeta(metaRecord) {
  return runIdbWrite(async () => {
    const db = await openChunkDb()
    if (!db) {
      return false
    }
    try {
      const tx = db.transaction(IDB_META_STORE, 'readwrite')
      tx.objectStore(IDB_META_STORE).put(metaRecord)
      await new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB meta write failed'))
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB meta write aborted'))
      })
      return true
    } catch (err) {
      warnIdbOnce('IndexedDB meta write failed', err)
      return false
    }
  })
}

async function idbGetChunk(cacheKey, chunkIdx) {
  const db = await openChunkDb()
  if (!db) {
    return null
  }
  try {
    const tx = db.transaction(IDB_CHUNKS_STORE, 'readonly')
    const raw = await idbReq(tx.objectStore(IDB_CHUNKS_STORE).get([cacheKey, chunkIdx]))
    if (raw instanceof Uint8Array) {
      return raw
    }
    if (ArrayBuffer.isView(raw)) {
      return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
    }
    if (raw && Object.prototype.toString.call(raw) === '[object ArrayBuffer]') {
      return new Uint8Array(raw)
    }
    return null
  } catch {
    return null
  }
}

async function idbDeleteChunksForKey(cacheKey, chunkIndices) {
  return runIdbWrite(async () => {
    const db = await openChunkDb()
    if (!db) {
      return
    }
    try {
      const tx = db.transaction([IDB_CHUNKS_STORE, IDB_META_STORE], 'readwrite')
      const chunkStore = tx.objectStore(IDB_CHUNKS_STORE)
      if (Array.isArray(chunkIndices)) {
        for (const idx of chunkIndices) {
          chunkStore.delete([cacheKey, idx])
        }
      } else if (typeof IDBKeyRange !== 'undefined') {
        chunkStore.delete(IDBKeyRange.bound([cacheKey, -1], [cacheKey, Number.MAX_SAFE_INTEGER]))
      }
      tx.objectStore(IDB_META_STORE).delete(cacheKey)
      await new Promise((resolve) => {
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
        tx.onabort = () => resolve()
      })
    } catch {
      // Ignore IDB deletion errors.
    }
  })
}

async function idbClearAll() {
  return runIdbWrite(async () => {
    const db = await openChunkDb()
    if (!db) {
      return
    }
    try {
      const tx = db.transaction([IDB_CHUNKS_STORE, IDB_META_STORE], 'readwrite')
      tx.objectStore(IDB_CHUNKS_STORE).clear()
      tx.objectStore(IDB_META_STORE).clear()
      await new Promise((resolve) => {
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
        tx.onabort = () => resolve()
      })
    } catch {
      // Ignore IDB clear errors.
    }
  })
}

// --- Serialized Cache Storage + combined 200 MB LRU cap ---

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
  for (const entry of inFlightDownloads.values()) {
    entry.abortController?.abort()
  }
  inFlightDownloads.clear()
  verifiedAtByKey.clear()
  await Promise.all([
    caches.delete(AUDIO_CACHE_NAME),
    caches.delete(META_CACHE_NAME),
    idbClearAll(),
  ])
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
    loadedBytes: entry.contiguousBytes,
    totalBytes: entry.totalLength,
    cached,
  })
}

async function evictOverCap(audioCache, meta, protectKey) {
  const partialList = await idbGetAllMeta()
  const combined = []
  let totalBytes = 0

  for (const [key, info] of Object.entries(meta)) {
    const size = Number(info?.sizeBytes ?? 0)
    totalBytes += size
    combined.push({
      kind: 'complete',
      key,
      size,
      lastAccessedAt: Number(info?.lastAccessedAt ?? 0),
    })
  }

  for (const partial of partialList) {
    if (!partial || typeof partial.cacheKey !== 'string') {
      continue
    }
    if (partial.cacheKey in meta) {
      continue
    }
    const size = Number(partial.bytesStored ?? 0)
    totalBytes += size
    combined.push({
      kind: 'partial',
      key: partial.cacheKey,
      size,
      lastAccessedAt: Number(partial.lastAccessedAt ?? 0),
      presentChunks: partial.presentChunks,
    })
  }

  if (totalBytes <= MAX_CACHE_BYTES) {
    return
  }

  combined.sort((a, b) => a.lastAccessedAt - b.lastAccessedAt)
  for (const item of combined) {
    if (totalBytes <= MAX_CACHE_BYTES) {
      break
    }
    if (protectKey && item.key === protectKey) {
      continue
    }
    if (item.kind === 'complete') {
      await audioCache.delete(item.key)
      verifiedAtByKey.delete(item.key)
      delete meta[item.key]
    } else {
      await idbDeleteChunksForKey(item.key, item.presentChunks)
      verifiedAtByKey.delete(item.key)
    }
    totalBytes -= item.size
  }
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

    // Drop any leftover partial IDB records for songs that are already complete in Cache Storage.
    const partialList = await idbGetAllMeta()
    for (const partial of partialList) {
      if (partial && validKeySet.has(partial.cacheKey)) {
        await idbDeleteChunksForKey(partial.cacheKey, partial.presentChunks)
      }
    }

    await evictOverCap(audioCache, meta, null)
    await writeMetaMap(meta)
  })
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
  const active = inFlightDownloads.get(cacheKey)
  if (active) {
    active.abortController?.abort()
    inFlightDownloads.delete(cacheKey)
  }
  await runMetaTask(async () => {
    const audioCache = await caches.open(AUDIO_CACHE_NAME)
    await audioCache.delete(cacheKey)
    const meta = await readMetaMap()
    if (cacheKey in meta) {
      delete meta[cacheKey]
      await writeMetaMap(meta)
    }
    const partial = await idbGetMeta(cacheKey)
    await idbDeleteChunksForKey(cacheKey, partial?.presentChunks)
  })
}

async function evictSongEntries(songId, keepCacheKey = null) {
  const encodedId = encodeURIComponent(songId)
  const expectedPath = `/api/songs/${encodedId}/audio`

  for (const [key, entry] of inFlightDownloads.entries()) {
    if (entry.songId === songId && (!keepCacheKey || key !== keepCacheKey)) {
      entry.abortController?.abort()
      inFlightDownloads.delete(key)
    }
  }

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
      if (!isMatch || (keepCacheKey && req.url === keepCacheKey)) {
        continue
      }
      await audioCache.delete(req)
      verifiedAtByKey.delete(req.url)
      if (req.url in meta) {
        delete meta[req.url]
        changed = true
      }
    }

    const partialList = await idbGetAllMeta()
    for (const partial of partialList) {
      if (
        partial &&
        partial.songId === songId &&
        (!keepCacheKey || partial.cacheKey !== keepCacheKey)
      ) {
        await idbDeleteChunksForKey(partial.cacheKey, partial.presentChunks)
        verifiedAtByKey.delete(partial.cacheKey)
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

    const partialList = await idbGetAllMeta()
    for (const partial of partialList) {
      if (!partial || typeof partial.cacheKey !== 'string') {
        continue
      }
      if (inFlightDownloads.has(partial.cacheKey)) {
        continue
      }
      const expectedKey = activeUrlBySongId.get(partial.songId)
      if (!expectedKey || expectedKey !== partial.cacheKey) {
        await idbDeleteChunksForKey(partial.cacheKey, partial.presentChunks)
        verifiedAtByKey.delete(partial.cacheKey)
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

// --- Active chunked download entry (hot RAM + non-blocking IndexedDB persistence) ---

function makeMetaSnapshot(entry) {
  const presentChunks = [...entry.presentChunks].sort((a, b) => a - b)
  return {
    cacheKey: entry.cacheKey,
    songId: entry.songId,
    contentType: entry.contentType,
    etag: entry.etag,
    lastModified: entry.lastModified,
    totalLength: entry.totalLength,
    chunkSize: CHUNK_SIZE,
    presentChunks,
    contiguousBytes: computeContiguousBytes(entry.presentChunks, entry.totalLength),
    bytesStored: computeStoredBytes(entry.presentChunks, entry.totalLength),
    complete: false,
    lastAccessedAt: Date.now(),
  }
}

function createDownloadEntry({
  cacheKey,
  songId,
  contentType,
  etag,
  lastModified,
  totalLength,
  presentChunks,
  contiguousBytes,
}) {
  return {
    cacheKey,
    songId,
    contentType,
    etag,
    lastModified,
    totalLength,
    totalChunks: Math.ceil(totalLength / CHUNK_SIZE),
    presentChunks: new Set(presentChunks),
    persistedChunks: new Set(presentChunks),
    hotChunks: new Map(), // chunkIdx -> Uint8Array (complete 512 KB chunk)
    liveChunkIdx: Math.floor(contiguousBytes / CHUNK_SIZE),
    liveChunkParts: [],
    liveChunkBytes: 0,
    streamOffset: contiguousBytes,
    contiguousBytes,
    abortController: null,
    upstreamReader: null,
    downloading: false,
    done: false,
    error: null,
    lastProgressSentAt: 0,
    pendingPersist: [],
    waiters: new Set(),
    revision: 0,
    activeSubscribers: 0,
    cleanupPending: false,
    idbVerified: false,
    idbVerifying: false,
    finalizing: false,
  }
}

function wakeWaiters(entry) {
  entry.revision += 1
  if (entry.waiters.size === 0) {
    return
  }
  const waiters = [...entry.waiters]
  entry.waiters.clear()
  for (const resolve of waiters) {
    resolve()
  }
}

function waitForEntryUpdate(entry) {
  if (entry.done || !entry.downloading) {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    entry.waiters.add(resolve)
  })
}

function trimHotChunks(entry) {
  if (idbDisabled || !entry.idbVerified || entry.hotChunks.size <= MAX_HOT_CHUNKS) {
    return
  }
  for (const idx of entry.hotChunks.keys()) {
    if (entry.hotChunks.size <= MAX_HOT_CHUNKS) {
      break
    }
    if (entry.persistedChunks.has(idx)) {
      entry.hotChunks.delete(idx)
    }
  }
}

function enqueuePersistChunk(entry, chunkIdx, bytes) {
  if (idbDisabled) {
    return
  }
  const snapshot = makeMetaSnapshot(entry)
  const expectedLen = bytes.byteLength
  const writePromise = idbPutChunk(entry.cacheKey, chunkIdx, bytes, snapshot)
    .then(async (ok) => {
      if (!ok) {
        return
      }
      if (!entry.idbVerified && !entry.idbVerifying) {
        entry.idbVerifying = true
        const check = await idbGetChunk(entry.cacheKey, chunkIdx)
        entry.idbVerifying = false
        if (check && check.byteLength === expectedLen) {
          entry.idbVerified = true
        } else {
          warnIdbOnce('IndexedDB chunk read-back mismatch; keeping chunks in memory', chunkIdx)
          idbDisabled = true
          return
        }
      }
      entry.persistedChunks.add(chunkIdx)
      trimHotChunks(entry)
    })
    .catch(() => {})
  entry.pendingPersist.push(writePromise)
}

function sealLiveChunk(entry) {
  if (entry.liveChunkBytes <= 0) {
    return
  }
  const idx = entry.liveChunkIdx
  const expected = expectedChunkLength(idx, entry.totalLength)
  if (entry.liveChunkBytes !== expected && !entry.done) {
    return
  }
  const full = flattenBytes(entry.liveChunkParts, entry.liveChunkBytes)
  entry.liveChunkParts = []
  entry.liveChunkBytes = 0
  entry.liveChunkIdx = idx + 1
  entry.hotChunks.set(idx, full)
  entry.presentChunks.add(idx)
  enqueuePersistChunk(entry, idx, full)
}

function appendStreamBytes(entry, incoming) {
  let offset = 0
  while (offset < incoming.byteLength) {
    const needed = expectedChunkLength(entry.liveChunkIdx, entry.totalLength) - entry.liveChunkBytes
    if (needed <= 0) {
      sealLiveChunk(entry)
      continue
    }
    const take = Math.min(needed, incoming.byteLength - offset)
    const slice = take === incoming.byteLength && offset === 0
      ? incoming
      : incoming.slice(offset, offset + take)
    entry.liveChunkParts.push(slice)
    entry.liveChunkBytes += slice.byteLength
    entry.streamOffset += slice.byteLength
    entry.contiguousBytes = Math.max(entry.contiguousBytes, entry.streamOffset)
    offset += take
    if (entry.liveChunkBytes === expectedChunkLength(entry.liveChunkIdx, entry.totalLength)) {
      sealLiveChunk(entry)
    }
  }
  // Wake pull() subscribers synchronously so playback never waits on IndexedDB writes.
  wakeWaiters(entry)
  postProgress(entry, false, false)
}

async function finalizePromotedCleanup(entry) {
  if (!entry.cleanupPending || entry.activeSubscribers > 0) {
    return
  }
  entry.cleanupPending = false
  await idbDeleteChunksForKey(entry.cacheKey, [...entry.presentChunks])
  entry.hotChunks.clear()
}

async function readChunkBytes(entry, chunkIdx) {
  if (entry.hotChunks.has(chunkIdx)) {
    return entry.hotChunks.get(chunkIdx)
  }
  if (chunkIdx === entry.liveChunkIdx && entry.liveChunkBytes > 0) {
    return flattenBytes(entry.liveChunkParts, entry.liveChunkBytes)
  }
  const fromIdb = await idbGetChunk(entry.cacheKey, chunkIdx)
  if (fromIdb) {
    return fromIdb
  }
  return null
}

async function readBytesFromCompleteCache(cacheKey, startByte, endByte) {
  try {
    const audioCache = await caches.open(AUDIO_CACHE_NAME)
    const complete = await audioCache.match(cacheKey)
    if (!complete) {
      return null
    }
    const blob = await complete.blob()
    if (startByte >= blob.size) {
      return null
    }
    const slice = blob.slice(startByte, Math.min(blob.size, endByte + 1))
    return new Uint8Array(await slice.arrayBuffer())
  } catch {
    return null
  }
}

async function promoteCompleteToCache(entry) {
  if (entry.finalizing) {
    return false
  }
  entry.finalizing = true
  try {
    if (entry.pendingPersist.length > 0) {
      await Promise.allSettled(entry.pendingPersist)
      entry.pendingPersist = []
    }
    if (entry.presentChunks.size !== entry.totalChunks) {
      return false
    }
    const orderedParts = []
    let total = 0
    for (let i = 0; i < entry.totalChunks; i += 1) {
      const part = await readChunkBytes(entry, i)
      const expected = expectedChunkLength(i, entry.totalLength)
      if (!part || part.byteLength !== expected) {
        return false
      }
      orderedParts.push(part)
      total += part.byteLength
    }
    if (total !== entry.totalLength) {
      return false
    }

    const blob = new Blob(orderedParts, { type: entry.contentType })
    if (blob.size !== entry.totalLength) {
      return false
    }

    const headers = new Headers({
      'content-type': entry.contentType,
      'content-length': String(entry.totalLength),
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

    const stored = await runMetaTask(async () => {
      const audioCache = await caches.open(AUDIO_CACHE_NAME)
      const meta = await readMetaMap()
      meta[entry.cacheKey] = {
        songId: entry.songId,
        sizeBytes: entry.totalLength,
        lastAccessedAt: Date.now(),
      }
      await evictOverCap(audioCache, meta, entry.cacheKey)
      try {
        await audioCache.put(entry.cacheKey, cachedResponse)
      } catch (err) {
        if (isQuotaError(err)) {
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

    if (stored) {
      entry.contiguousBytes = entry.totalLength
      postProgress(entry, true, true)
      entry.cleanupPending = true
      // Defer deleting temp chunks until all active stream readers close so seeks never truncate.
      await finalizePromotedCleanup(entry)
    }
    return stored
  } finally {
    entry.finalizing = false
  }
}

function createChunkedResponse(entry, rangeHeader) {
  const total = entry.totalLength
  const baseHeaders = new Headers()
  if (entry.etag) {
    baseHeaders.set('etag', entry.etag)
  }
  if (entry.lastModified) {
    baseHeaders.set('last-modified', entry.lastModified)
  }

  let status = 200
  let cursor = 0
  let endByte = total - 1
  let headers

  if (rangeHeader) {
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
      cursor = parsed.start
      endByte = parsed.end
      headers = buildRangeHeaders(baseHeaders, entry.contentType, cursor, endByte, total)
    }
  }

  if (!headers) {
    headers = new Headers({
      'content-type': entry.contentType || 'application/octet-stream',
      'accept-ranges': 'bytes',
      'content-length': String(total),
      'x-content-type-options': 'nosniff',
    })
    if (entry.etag) {
      headers.set('etag', entry.etag)
    }
    if (entry.lastModified) {
      headers.set('last-modified', entry.lastModified)
    }
  }

  let cancelled = false
  let closedOrReleased = false
  /** @type {ReadableStreamDefaultReader<Uint8Array> | null} */
  let fallbackReader = null
  entry.activeSubscribers += 1

  const releaseSubscriber = () => {
    if (closedOrReleased) {
      return
    }
    closedOrReleased = true
    entry.activeSubscribers = Math.max(0, entry.activeSubscribers - 1)
    if (entry.activeSubscribers === 0 && entry.cleanupPending) {
      void finalizePromotedCleanup(entry)
    }
  }

  const stream = new ReadableStream({
    async pull(controller) {
      while (!cancelled) {
        if (cursor > endByte) {
          releaseSubscriber()
          controller.close()
          return
        }

        // If a previous chunk was unexpectedly missing from local storage, stream the tail
        // directly from the server so playback never deadlocks on a spinner.
        if (fallbackReader) {
          try {
            const { value, done } = await fallbackReader.read()
            if (cancelled) {
              return
            }
            if (done) {
              releaseSubscriber()
              controller.close()
              return
            }
            if (value && value.byteLength > 0) {
              cursor += value.byteLength
              controller.enqueue(value)
              return
            }
            continue
          } catch (err) {
            releaseSubscriber()
            controller.error(err)
            return
          }
        }

        const revBefore = entry.revision
        const chunkIdx = Math.floor(cursor / CHUNK_SIZE)
        const chunkStart = chunkIdx * CHUNK_SIZE
        const available = await readChunkBytes(entry, chunkIdx)
        if (cancelled) {
          return
        }
        if (available) {
          const localStart = cursor - chunkStart
          if (localStart < available.byteLength) {
            const localEnd = Math.min(available.byteLength, endByte - chunkStart + 1)
            if (localEnd > localStart) {
              const piece = available.slice(localStart, localEnd)
              cursor += piece.byteLength
              controller.enqueue(piece)
              return
            }
          }
        }
        if (entry.revision !== revBefore) {
          continue
        }

        // Chunk expected to exist locally is missing (e.g. promoted or IDB evicted):
        // check complete Cache Storage first, then fall back to a direct Range request.
        // Only fall back behind contiguousBytes when the entry itself has not errored
        // (errors like 'Audio version changed' or 'Song unavailable' must propagate cleanly).
        if (cursor < entry.contiguousBytes && !entry.error) {
          const fromComplete = await readBytesFromCompleteCache(entry.cacheKey, cursor, endByte)
          if (cancelled) {
            return
          }
          if (fromComplete && fromComplete.byteLength > 0) {
            cursor += fromComplete.byteLength
            controller.enqueue(fromComplete)
            return
          }
          try {
            const directResp = await fetch(entry.cacheKey, {
              method: 'GET',
              headers: { range: `bytes=${cursor}-${endByte}` },
              credentials: 'same-origin',
            })
            if (directResp.ok && directResp.body) {
              fallbackReader = directResp.body.getReader()
              continue
            }
          } catch (err) {
            releaseSubscriber()
            controller.error(err)
            return
          }
        }

        if (entry.done) {
          releaseSubscriber()
          if (entry.error) {
            controller.error(entry.error)
          } else {
            controller.close()
          }
          return
        }
        if (!entry.downloading) {
          releaseSubscriber()
          controller.close()
          return
        }
        await waitForEntryUpdate(entry)
      }
    },
    cancel() {
      cancelled = true
      fallbackReader?.cancel().catch(() => {})
      fallbackReader = null
      releaseSubscriber()
      wakeWaiters(entry)
    },
  })

  return new Response(stream, { status, headers })
}

function abortOtherInFlight(activeKey) {
  for (const [key, entry] of inFlightDownloads.entries()) {
    if (key !== activeKey && entry.downloading) {
      entry.downloading = false
      entry.done = true
      entry.error = new Error('Download paused for another track')
      entry.upstreamReader?.cancel().catch(() => {})
      entry.abortController?.abort()
      wakeWaiters(entry)
      inFlightDownloads.delete(key)
    }
  }
}

async function pumpUpstreamResponse(entry, upstreamResponse) {
  const reader = upstreamResponse.body?.getReader()
  entry.upstreamReader = reader ?? null
  if (!reader) {
    entry.downloading = false
    entry.done = true
    entry.error = new Error('Missing audio stream body')
    wakeWaiters(entry)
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
      if (entry.streamOffset + value.byteLength > entry.totalLength) {
        entry.error = new Error('Audio stream exceeded expected size')
        entry.abortController?.abort()
        break
      }
      appendStreamBytes(entry, value)
    }

    entry.downloading = false
    entry.done = true
    if (!entry.error && entry.streamOffset === entry.totalLength) {
      sealLiveChunk(entry)
      wakeWaiters(entry)
      await promoteCompleteToCache(entry)
    } else {
      // Incomplete download: leave persisted full 512 KB chunks intact for future resume.
      if (!entry.error) {
        entry.error = new Error('Audio download ended before completion')
      }
      wakeWaiters(entry)
      if (entry.pendingPersist.length > 0) {
        await Promise.allSettled(entry.pendingPersist)
      }
      if (!idbDisabled && entry.presentChunks.size > 0) {
        await idbPutMeta(makeMetaSnapshot(entry))
      }
    }
  } catch (err) {
    entry.downloading = false
    entry.done = true
    entry.error = err instanceof Error ? err : new Error('Audio stream failed')
    wakeWaiters(entry)
    if (entry.pendingPersist.length > 0) {
      await Promise.allSettled(entry.pendingPersist)
    }
    if (!idbDisabled && entry.presentChunks.size > 0) {
      await idbPutMeta(makeMetaSnapshot(entry))
    }
  } finally {
    entry.upstreamReader = null
    inFlightDownloads.delete(entry.cacheKey)
  }
}

async function resumeDownloadIntoEntry(entry, target) {
  const resumeOffset = entry.streamOffset
  const abortController = new AbortController()
  entry.abortController = abortController
  entry.downloading = true

  try {
    const headers = new Headers({ range: `bytes=${resumeOffset}-` })
    if (entry.etag) {
      headers.set('if-range', entry.etag)
    }
    const resp = await fetch(target.cacheKey, {
      method: 'GET',
      headers,
      credentials: 'same-origin',
      signal: abortController.signal,
    })

    if (resp.status === 404) {
      entry.downloading = false
      entry.done = true
      entry.error = new Error('Song unavailable')
      wakeWaiters(entry)
      inFlightDownloads.delete(target.cacheKey)
      await evictSongEntries(target.songId)
      await notifyClients({
        type: 'AUDIO_CACHE_EVICTED',
        songId: target.songId,
        url: target.cacheKey,
        reason: 'unavailable',
      })
      return
    }

    if (resp.status === 200) {
      // Server ignored Range (If-Range mismatch / replaced file): discard partial chunks
      // and never mix old bytes already handed to <audio> with the new version.
      await idbDeleteChunksForKey(target.cacheKey, [...entry.presentChunks])
      resp.body?.cancel().catch(() => {})
      entry.downloading = false
      entry.done = true
      entry.error = new Error('Audio version changed')
      wakeWaiters(entry)
      inFlightDownloads.delete(target.cacheKey)
      verifiedAtByKey.delete(target.cacheKey)
      await notifyClients({
        type: 'AUDIO_CACHE_EVICTED',
        songId: target.songId,
        url: target.cacheKey,
        reason: 'replaced',
      })
      return
    }

    if (resp.status === 206) {
      const contentRange = parseContentRange(resp.headers.get('content-range'))
      const respEtag = resp.headers.get('etag') ?? ''
      const respType = normalizeMime(resp.headers.get('content-type'))
      const etagMismatch = (entry.etag !== '' || respEtag !== '') && respEtag !== entry.etag
      const typeMismatch = !ALLOWED_AUDIO_TYPES.has(respType) || respType !== entry.contentType
      const rangeMismatch =
        !contentRange ||
        contentRange.start !== resumeOffset ||
        contentRange.total !== entry.totalLength

      if (etagMismatch || typeMismatch || rangeMismatch) {
        // Never mix chunks from two different versions or lengths!
        resp.body?.cancel().catch(() => {})
        await idbDeleteChunksForKey(target.cacheKey, [...entry.presentChunks])
        entry.downloading = false
        entry.done = true
        entry.error = new Error('Audio version changed')
        wakeWaiters(entry)
        inFlightDownloads.delete(target.cacheKey)
        verifiedAtByKey.delete(target.cacheKey)
        await notifyClients({
          type: 'AUDIO_CACHE_EVICTED',
          songId: target.songId,
          url: target.cacheKey,
          reason: 'replaced',
        })
        return
      }

      verifiedAtByKey.set(target.cacheKey, Date.now())
      await pumpUpstreamResponse(entry, resp)
      return
    }

    entry.downloading = false
    entry.done = true
    entry.error = new Error(`Unexpected resume status ${resp.status}`)
    wakeWaiters(entry)
    inFlightDownloads.delete(target.cacheKey)
  } catch (err) {
    entry.downloading = false
    entry.done = true
    entry.error = err instanceof Error ? err : new Error('Resume failed')
    wakeWaiters(entry)
    inFlightDownloads.delete(target.cacheKey)
  }
}

// --- Complete cache serving & 1.5s visibility check ---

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
  return fetch(target.cacheKey, {
    method: 'GET',
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
  })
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
    // 1. Complete verified audio in Cache Storage.
    const audioCache = await caches.open(AUDIO_CACHE_NAME)
    const cachedResponse = await audioCache.match(target.cacheKey)
    if (cachedResponse) {
      abortOtherInFlight(target.cacheKey)
      return await handleCachedAudioRequest(cachedResponse, request, target, event)
    }

    const requestedRange = parseUnboundedRangeStart(rangeHeader)
    const startByte = requestedRange ? requestedRange.start : 0

    // 2. Active in-flight download for this exact versioned URL.
    const existing = inFlightDownloads.get(target.cacheKey)
    if (existing && !existing.done) {
      if (startByte < existing.contiguousBytes || startByte === 0) {
        return createChunkedResponse(existing, rangeHeader)
      }
      // Seek beyond downloaded bytes: normal Range request without touching main download!
      return fetch(request)
    }

    // 3. Partial chunks persisted in IndexedDB (after pause, reload, tab hide, or SW restart).
    const savedMeta = await idbGetMeta(target.cacheKey)
    if (
      savedMeta &&
      savedMeta.totalLength > 0 &&
      savedMeta.contiguousBytes > 0 &&
      Array.isArray(savedMeta.presentChunks)
    ) {
      if (startByte >= savedMeta.contiguousBytes) {
        // Seek beyond persisted bytes: normal Range request without discarding partial chunks.
        return fetch(request)
      }

      abortOtherInFlight(target.cacheKey)
      const entry = createDownloadEntry({
        cacheKey: target.cacheKey,
        songId: target.songId,
        contentType: savedMeta.contentType,
        etag: savedMeta.etag ?? '',
        lastModified: savedMeta.lastModified ?? '',
        totalLength: savedMeta.totalLength,
        presentChunks: savedMeta.presentChunks,
        contiguousBytes: savedMeta.contiguousBytes,
      })
      inFlightDownloads.set(target.cacheKey, entry)
      postProgress(entry, false, true)

      // Touch LRU timestamp without blocking playback.
      void idbPutMeta({ ...savedMeta, lastAccessedAt: Date.now() })

      // Resume ONLY the missing tail bytes while immediately serving local chunks 0..contiguousBytes!
      if (entry.contiguousBytes < entry.totalLength) {
        event.waitUntil(resumeDownloadIntoEntry(entry, target))
      } else {
        entry.done = true
        event.waitUntil(promoteCompleteToCache(entry))
      }
      return createChunkedResponse(entry, rangeHeader)
    }

    // 4. Brand-new song seek directly past byte 0: normal Range request immediately.
    if (requestedRange && requestedRange.start > 0) {
      abortOtherInFlight(target.cacheKey)
      return fetch(request)
    }

    // 5. First play from byte 0: ONE full GET, stream chunks immediately, persist non-blockingly.
    abortOtherInFlight(target.cacheKey)
    const abortController = new AbortController()
    const upstream = await fetch(target.cacheKey, {
      method: 'GET',
      credentials: 'same-origin',
      signal: abortController.signal,
    })

    const cacheCheck = isCacheableAudioResponse(upstream)
    if (!cacheCheck.ok || cacheCheck.contentLength === null) {
      if (rangeHeader) {
        upstream.body?.cancel().catch(() => {})
        return fetch(request)
      }
      return upstream
    }

    // Evict any older versions of this song in the background.
    event.waitUntil(evictSongEntries(target.songId, target.cacheKey))

    const entry = createDownloadEntry({
      cacheKey: target.cacheKey,
      songId: target.songId,
      contentType: cacheCheck.contentType,
      etag: upstream.headers.get('etag') ?? '',
      lastModified: upstream.headers.get('last-modified') ?? '',
      totalLength: cacheCheck.contentLength,
      presentChunks: [],
      contiguousBytes: 0,
    })
    entry.abortController = abortController
    entry.downloading = true

    inFlightDownloads.set(target.cacheKey, entry)
    verifiedAtByKey.set(target.cacheKey, Date.now())
    event.waitUntil(pumpUpstreamResponse(entry, upstream))
    return createChunkedResponse(entry, rangeHeader)
  } catch {
    return fetch(request)
  }
}

async function handleGetProgress(rawUrl, songId) {
  const fullUrl = new URL(rawUrl, self.location.origin).toString()
  const target = parseAudioTarget(fullUrl)
  if (!target) {
    return
  }

  try {
    const audioCache = await caches.open(AUDIO_CACHE_NAME)
    const complete = await audioCache.match(target.cacheKey)
    if (complete) {
      const len = parseStrictContentLength(complete.headers.get('content-length')) ?? 0
      await notifyClients({
        type: 'AUDIO_CACHE_PROGRESS',
        url: target.cacheKey,
        songId: target.songId || songId,
        loadedBytes: len,
        totalBytes: len,
        cached: true,
      })
      return
    }

    const active = inFlightDownloads.get(target.cacheKey)
    if (active) {
      await notifyClients({
        type: 'AUDIO_CACHE_PROGRESS',
        url: target.cacheKey,
        songId: target.songId || songId,
        loadedBytes: active.contiguousBytes,
        totalBytes: active.totalLength,
        cached: false,
      })
      return
    }

    const partial = await idbGetMeta(target.cacheKey)
    if (partial && partial.contiguousBytes > 0 && partial.totalLength > 0) {
      await notifyClients({
        type: 'AUDIO_CACHE_PROGRESS',
        url: target.cacheKey,
        songId: target.songId || songId,
        loadedBytes: partial.contiguousBytes,
        totalBytes: partial.totalLength,
        cached: false,
      })
    }
  } catch {
    // Ignore progress lookup failures.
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
  if (data.type === 'CACHE_GET_PROGRESS' && typeof data.url === 'string') {
    event.waitUntil(handleGetProgress(data.url, typeof data.songId === 'string' ? data.songId : ''))
    return
  }
  if (data.type === 'CACHE_ABORT_OTHERS') {
    const activeTarget =
      typeof data.url === 'string'
        ? parseAudioTarget(new URL(data.url, self.location.origin).toString())
        : null
    abortOtherInFlight(activeTarget ? activeTarget.cacheKey : null)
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
