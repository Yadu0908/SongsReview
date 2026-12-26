const ANON_ID_KEY = 'srw-anon-listener-id'

function generateAnonymousId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  const part = () => Math.random().toString(16).slice(2, 10)
  return `anon-${part()}-${part()}`
}

/**
 * Returns a random anonymous listener ID stored locally in this browser.
 * Contains no personal data.
 */
export function getAnonymousListenerId(): string {
  try {
    const existing = window.localStorage.getItem(ANON_ID_KEY)
    if (existing && existing.length > 0) {
      return existing
    }
    const created = generateAnonymousId()
    window.localStorage.setItem(ANON_ID_KEY, created)
    return created
  } catch {
    return generateAnonymousId()
  }
}
