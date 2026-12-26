import { AwsClient } from 'aws4fetch'

export interface B2FetchOptions {
  method: 'GET' | 'HEAD'
  range?: string | null
  ifRange?: string | null
  ifNoneMatch?: string | null
}

export interface B2PutOptions {
  body: ReadableStream<Uint8Array>
  contentType: string
  contentLength: number
}

function normalizeEndpoint(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '')
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}

function inferRegion(endpointUrl: string): string {
  try {
    const { hostname } = new URL(endpointUrl)
    const match = /^s3\.([a-z0-9-]+)\.backblazeb2\.com$/i.exec(hostname)
    if (match?.[1]) {
      return match[1]
    }
  } catch {
    // Fall back to default signing region.
  }
  return 'us-east-1'
}

export function isSafeStorageKey(key: string): boolean {
  if (!key || key.startsWith('/') || key.includes('\\')) {
    return false
  }
  return key.split('/').every((segment) => segment.length > 0 && segment !== '.' && segment !== '..')
}

function buildObjectUrl(endpoint: string, bucket: string, key: string): string {
  const encodedBucket = encodeURIComponent(bucket.trim())
  const encodedKey = key
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
  return `${endpoint}/${encodedBucket}/${encodedKey}`
}

function createB2Client(env: Env): { client: AwsClient; endpoint: string } {
  if (!hasB2Credentials(env)) {
    throw new Error('Storage not configured')
  }
  const endpoint = normalizeEndpoint(env.B2_ENDPOINT)
  const region = inferRegion(endpoint)
  const client = new AwsClient({
    accessKeyId: env.B2_KEY_ID.trim(),
    secretAccessKey: env.B2_APP_KEY.trim(),
    service: 's3',
    region,
  })
  return { client, endpoint }
}

export function hasB2Credentials(env: Env): boolean {
  return (
    typeof env.B2_ENDPOINT === 'string' &&
    env.B2_ENDPOINT.trim().length > 0 &&
    typeof env.B2_BUCKET === 'string' &&
    env.B2_BUCKET.trim().length > 0 &&
    typeof env.B2_KEY_ID === 'string' &&
    env.B2_KEY_ID.trim().length > 0 &&
    typeof env.B2_APP_KEY === 'string' &&
    env.B2_APP_KEY.trim().length > 0
  )
}

export async function fetchB2Object(
  env: Env,
  key: string,
  options: B2FetchOptions,
): Promise<Response> {
  if (!isSafeStorageKey(key)) {
    throw new Error('Invalid storage key')
  }
  const { client, endpoint } = createB2Client(env)
  const headers = new Headers()
  if (options.range) {
    headers.set('range', options.range)
  }
  if (options.ifRange) {
    headers.set('if-range', options.ifRange)
  }
  if (options.ifNoneMatch) {
    headers.set('if-none-match', options.ifNoneMatch)
  }
  const url = buildObjectUrl(endpoint, env.B2_BUCKET, key)
  return client.fetch(url, {
    method: options.method,
    headers,
  })
}

/**
 * Streams a request body directly to private B2 using UNSIGNED-PAYLOAD so
 * aws4fetch never buffers up to 95 MB in Worker memory.
 */
export async function putB2Object(
  env: Env,
  key: string,
  options: B2PutOptions,
): Promise<Response> {
  if (!isSafeStorageKey(key)) {
    throw new Error('Invalid storage key')
  }
  const { client, endpoint } = createB2Client(env)
  const url = buildObjectUrl(endpoint, env.B2_BUCKET, key)
  const headers = new Headers({
    'content-type': options.contentType,
    'content-length': String(options.contentLength),
    'x-amz-content-sha256': 'UNSIGNED-PAYLOAD',
  })
  // FixedLengthStream lets workerd stream directly to B2 with an exact Content-Length
  // (without buffering in memory or falling back to chunked encoding that B2 rejects).
  const fixed = new FixedLengthStream(options.contentLength)
  const pipePromise = options.body.pipeTo(fixed.writable)
  pipePromise.catch(() => undefined)
  const response = await client.fetch(url, {
    method: 'PUT',
    headers,
    body: fixed.readable,
  })
  await pipePromise
  return response
}

export async function deleteB2Object(env: Env, key: string): Promise<boolean> {
  if (!isSafeStorageKey(key)) {
    return false
  }
  const { client, endpoint } = createB2Client(env)
  const url = buildObjectUrl(endpoint, env.B2_BUCKET, key)
  const response = await client.fetch(url, { method: 'DELETE' })
  return response.ok || response.status === 204 || response.status === 404
}
