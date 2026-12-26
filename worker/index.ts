interface HealthPayload {
  ok: boolean
  d1: boolean
  storage: boolean
}

function jsonResponse(payload: HealthPayload | { error: string }, status: number): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

function hasNonEmptyValue(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0
}

function hasB2Config(env: Env): boolean {
  return (
    hasNonEmptyValue(env.B2_ENDPOINT) &&
    hasNonEmptyValue(env.B2_BUCKET) &&
    hasNonEmptyValue(env.B2_KEY_ID) &&
    hasNonEmptyValue(env.B2_APP_KEY)
  )
}

async function handleHealth(env: Env): Promise<Response> {
  let d1: boolean

  try {
    const row = await env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>()
    d1 = row?.ok === 1
  } catch {
    d1 = false
  }

  const storage = hasB2Config(env)
  const ok = d1 && storage
  return jsonResponse({ ok, d1, storage }, ok ? 200 : 500)
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/api/health' && request.method === 'GET') {
      return handleHealth(env)
    }

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return jsonResponse({ error: 'Not found' }, 404)
    }

    return new Response('Not found', { status: 404 })
  },
} satisfies ExportedHandler<Env>
