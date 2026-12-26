import { AwsClient } from 'aws4fetch'

export interface B2FetchOptions {
  method: 'GET' | 'HEAD'
  range?: string | null
  ifRange?: string | null
  ifNoneMatch?: string | null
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
  if (!hasB2Credentials(env)) {
    throw new Error('Storage not configured')
  }
  if (!isSafeStorageKey(key)) {
    throw new Error('Invalid storage key')
  }

  const endpoint = normalizeEndpoint(env.B2_ENDPOINT)
  const region = inferRegion(endpoint)
  const client = new AwsClient({
    accessKeyId: env.B2_KEY_ID.trim(),
    secretAccessKey: env.B2_APP_KEY.trim(),
    service: 's3',
    region,
  })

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
