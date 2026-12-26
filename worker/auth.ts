export interface AuthEnv extends Env {
  ADMIN_PASSWORD?: string
  SESSION_SECRET?: string
}

export const SESSION_COOKIE_NAME = 'srw_admin_session'
export const SESSION_TTL_SECONDS = 60 * 60 * 24
export const MAX_LOGIN_ATTEMPTS = 10
export const LOGIN_WINDOW_MS = 15 * 60 * 1000
export const LOGIN_LOCKOUT_MS = 5 * 60 * 1000

const encoder = new TextEncoder()

interface SessionPayload {
  sub: 'admin'
  iat: number
  exp: number
}

interface LoginAttemptRow {
  ip_key: string
  failed_count: number
  window_start_ms: number
  blocked_until_ms: number
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64UrlToBytes(input: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) {
    return null
  }
  const padLen = (4 - (input.length % 4)) % 4
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen)
  try {
    const binary = atob(base64)
    const out = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i)
    }
    return out
  } catch {
    return null
  }
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
}

export function hasAuthSecrets(env: AuthEnv): boolean {
  return (
    typeof env.ADMIN_PASSWORD === 'string' &&
    env.ADMIN_PASSWORD.length > 0 &&
    typeof env.SESSION_SECRET === 'string' &&
    env.SESSION_SECRET.length >= 16
  )
}

/** Constant-time password check using keyed HMAC-SHA256 digests so length never leaks. */
export async function verifyPasswordConstantTime(
  candidate: string,
  expected: string,
  secret: string,
): Promise<boolean> {
  const key = await importHmacKey(secret)
  const expectedMac = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(expected)))
  const candidateMac = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, encoder.encode(candidate)),
  )
  let diff = 0
  for (let i = 0; i < expectedMac.length; i += 1) {
    diff |= expectedMac[i] ^ candidateMac[i]
  }
  return diff === 0
}

export function parseCookies(cookieHeader: string | null): Map<string, string> {
  const map = new Map<string, string>()
  if (!cookieHeader) {
    return map
  }
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=')
    if (eq <= 0) {
      continue
    }
    const name = part.slice(0, eq).trim()
    const value = part.slice(eq + 1).trim()
    if (name.length > 0) {
      map.set(name, value)
    }
  }
  return map
}

export async function createSessionCookie(secret: string): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000)
  const payload: SessionPayload = {
    sub: 'admin',
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SECONDS,
  }
  const encodedPayload = bytesToBase64Url(encoder.encode(JSON.stringify(payload)))
  const key = await importHmacKey(secret)
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(encodedPayload)))
  const token = `${encodedPayload}.${bytesToBase64Url(sig)}`
  return `${SESSION_COOKIE_NAME}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_SECONDS}`
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE_NAME}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`
}

export async function isAuthenticatedAdmin(request: Request, env: AuthEnv): Promise<boolean> {
  if (!hasAuthSecrets(env) || !env.SESSION_SECRET) {
    return false
  }
  const token = parseCookies(request.headers.get('cookie')).get(SESSION_COOKIE_NAME)
  if (!token) {
    return false
  }
  const dot = token.indexOf('.')
  if (dot <= 0 || token.indexOf('.', dot + 1) !== -1) {
    return false
  }
  const encodedPayload = token.slice(0, dot)
  const encodedSig = token.slice(dot + 1)
  const sigBytes = base64UrlToBytes(encodedSig)
  const payloadBytes = base64UrlToBytes(encodedPayload)
  if (!sigBytes || !payloadBytes) {
    return false
  }

  const key = await importHmacKey(env.SESSION_SECRET)
  const valid = await crypto.subtle.verify(
    'HMAC',
    key,
    sigBytes,
    encoder.encode(encodedPayload),
  )
  if (!valid) {
    return false
  }

  try {
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as Partial<SessionPayload>
    const nowSec = Math.floor(Date.now() / 1000)
    return parsed.sub === 'admin' && typeof parsed.exp === 'number' && parsed.exp > nowSec
  } catch {
    return false
  }
}

export function isValidAdminOrigin(request: Request, allowMissingOnSafeMethod = false): boolean {
  const url = new URL(request.url)
  const origin = request.headers.get('origin')
  const fetchSite = request.headers.get('sec-fetch-site')

  if (fetchSite && fetchSite.toLowerCase() === 'cross-site') {
    return false
  }

  if (origin !== null) {
    return origin === url.origin
  }

  const method = request.method.toUpperCase()
  return allowMissingOnSafeMethod && (method === 'GET' || method === 'HEAD')
}

export function getClientIpKey(request: Request): string {
  const cfIp = request.headers.get('cf-connecting-ip')?.trim()
  if (cfIp && cfIp.length > 0 && cfIp.length <= 128) {
    return cfIp
  }
  return 'local'
}

export async function checkLoginRateLimit(
  env: Env,
  ipKey: string,
  nowMs = Date.now(),
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const row = await env.DB.prepare(
    'SELECT ip_key, failed_count, window_start_ms, blocked_until_ms FROM login_attempts WHERE ip_key = ? LIMIT 1',
  )
    .bind(ipKey)
    .first<LoginAttemptRow>()

  if (!row) {
    return { allowed: true, retryAfterSeconds: 0 }
  }
  if (row.blocked_until_ms > nowMs) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((row.blocked_until_ms - nowMs) / 1000)),
    }
  }
  return { allowed: true, retryAfterSeconds: 0 }
}

export async function recordFailedLogin(
  env: Env,
  ipKey: string,
  nowMs = Date.now(),
): Promise<{ blocked: boolean; retryAfterSeconds: number }> {
  const row = await env.DB.prepare(
    'SELECT ip_key, failed_count, window_start_ms, blocked_until_ms FROM login_attempts WHERE ip_key = ? LIMIT 1',
  )
    .bind(ipKey)
    .first<LoginAttemptRow>()

  const lockExpired = row !== null && row.blocked_until_ms > 0 && row.blocked_until_ms <= nowMs
  const withinWindow =
    row !== null && !lockExpired && nowMs - row.window_start_ms < LOGIN_WINDOW_MS
  const nextCount = withinWindow ? row.failed_count + 1 : 1
  const nextWindowStart = withinWindow ? row.window_start_ms : nowMs
  const blockedUntil = nextCount >= MAX_LOGIN_ATTEMPTS ? nowMs + LOGIN_LOCKOUT_MS : 0

  await env.DB.prepare(
    `INSERT INTO login_attempts (ip_key, failed_count, window_start_ms, blocked_until_ms)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(ip_key) DO UPDATE SET
       failed_count = excluded.failed_count,
       window_start_ms = excluded.window_start_ms,
       blocked_until_ms = excluded.blocked_until_ms`,
  )
    .bind(ipKey, nextCount, nextWindowStart, blockedUntil)
    .run()

  return {
    blocked: blockedUntil > nowMs,
    retryAfterSeconds:
      blockedUntil > nowMs ? Math.max(1, Math.ceil((blockedUntil - nowMs) / 1000)) : 0,
  }
}

export async function clearLoginAttempts(env: Env, ipKey: string): Promise<void> {
  await env.DB.prepare('DELETE FROM login_attempts WHERE ip_key = ?').bind(ipKey).run()
}
