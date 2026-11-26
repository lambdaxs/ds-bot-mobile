import { gatewayBaseUrl, mobileAuthHeaders } from '../nav/panels.ts'
import type { PhoneIdentity, SavedComputer } from '../store.ts'

const DEFAULT_TIMEOUT_MS = 20_000
const MEDIA_TOKEN_REFRESH_MARGIN_MS = 5 * 60_000

const mediaTokenCache = new Map<string, { token: string; expiresAt: number }>()
const mediaTokenInflight = new Map<string, Promise<string>>()

/** Obtain a cached read-only Bearer media token (6h TTL, device-bound, revocable) for multi-Range audio/image/file streaming. */
export async function getMediaToken(
  computer: SavedComputer,
  identity: PhoneIdentity,
  forceRefresh = false,
): Promise<string> {
  const key = `${computer.hostDeviceId}:${identity.deviceId}`
  if (!forceRefresh) {
    const cached = mediaTokenCache.get(key)
    if (cached && cached.expiresAt - Date.now() > MEDIA_TOKEN_REFRESH_MARGIN_MS) {
      return cached.token
    }
  }
  const existing = mediaTokenInflight.get(key)
  if (existing && !forceRefresh) return existing

  const promise = (async () => {
    const base = gatewayBaseUrl(computer.server)
    if (base === null) throw new Error('Invalid server address')
    const pathname = '/api/mobile/media-token'
    const headers = {
      Accept: 'application/json',
      ...mobileAuthHeaders({ identity, computer, method: 'POST', pathname }),
    }
    const res = await fetch(`${base}${pathname}`, { method: 'POST', headers })
    const text = await res.text()
    let parsed: any = null
    try { parsed = text ? JSON.parse(text) : null } catch { /* ignore */ }
    if (!res.ok || parsed?.ok !== true || typeof parsed?.token !== 'string') {
      throw new Error(typeof parsed?.error === 'string' ? parsed.error : `HTTP ${res.status}`)
    }
    const expiresAt = typeof parsed.expiresAt === 'number' ? parsed.expiresAt : Date.now() + 3600_000
    mediaTokenCache.set(key, { token: parsed.token, expiresAt })
    return parsed.token as string
  })().finally(() => {
    mediaTokenInflight.delete(key)
  })
  mediaTokenInflight.set(key, promise)
  return promise
}

/** Build an authenticated media URL + Authorization header for native Audio, Image, and File downloads. */
export function mobileMediaSource(
  computer: SavedComputer,
  mediaToken: string,
  upstreamPath: string,
): { uri: string; headers: Record<string, string> } {
  const base = gatewayBaseUrl(computer.server)
  if (base === null) throw new Error('Invalid server address')
  const { pathname: upPath, search } = normalizeUpstreamPath(upstreamPath)
  return {
    uri: `${base}/api/mobile/proxy${upPath}${search}`,
    headers: { Authorization: `Bearer ${mediaToken}` },
  }
}

function normalizeUpstreamPath(rawPath: string): { pathname: string; search: string } {
  const trimmed = rawPath.trim()
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  const qIndex = withSlash.indexOf('?')
  if (qIndex === -1) return { pathname: withSlash, search: '' }
  return { pathname: withSlash.slice(0, qIndex), search: withSlash.slice(qIndex) }
}

/** Build a single-hop signed request descriptor for native media/image/fetch callers. */
export function mobileSignedProxyRequest(
  computer: SavedComputer,
  identity: PhoneIdentity,
  upstreamPath: string,
  method = 'GET',
): { url: string; pathname: string; headers: Record<string, string> } {
  const base = gatewayBaseUrl(computer.server)
  if (base === null) throw new Error('Invalid server address')
  const { pathname: upPath, search } = normalizeUpstreamPath(upstreamPath)
  const pathname = `/api/mobile/proxy${upPath}`
  const headers = mobileAuthHeaders({
    identity,
    computer,
    method: method.toUpperCase(),
    pathname,
  })
  return {
    url: `${base}${pathname}${search}`,
    pathname,
    headers,
  }
}

/** Single-hop signed fetch to a DSH plugin HTTP backend via /api/mobile/proxy/* (no double FRP auth_request). */
export async function mobileProxyFetch(
  computer: SavedComputer,
  identity: PhoneIdentity,
  upstreamPath: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  const method = (init.method ?? 'GET').toUpperCase()
  const signed = mobileSignedProxyRequest(computer, identity, upstreamPath, method)
  const mergedHeaders = new Headers(init.headers)
  for (const [k, v] of Object.entries(signed.headers)) mergedHeaders.set(k, v)

  const timeoutMs = init.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const controller = typeof AbortController === 'function' ? new AbortController() : undefined
  const timer = controller && !init.signal ? setTimeout(() => controller.abort(), timeoutMs) : undefined
  try {
    return await fetch(signed.url, {
      ...init,
      method,
      headers: mergedHeaders,
      signal: init.signal ?? controller?.signal,
    })
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/** Convenience JSON caller over single-hop signed /api/mobile/proxy/*. */
export async function mobileProxyJson<T = any>(
  computer: SavedComputer,
  identity: PhoneIdentity,
  upstreamPath: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const headers = new Headers(init.headers)
  if (!headers.has('Accept')) headers.set('Accept', 'application/json')
  const res = await mobileProxyFetch(computer, identity, upstreamPath, { ...init, headers })
  const text = await res.text()
  let parsed: any = null
  try { parsed = text ? JSON.parse(text) : null } catch { /* fall through */ }
  if (!res.ok) {
    const msg = typeof parsed?.error === 'string'
      ? parsed.error
      : typeof parsed?.error?.message === 'string'
        ? parsed.error.message
        : `HTTP ${res.status}`
    throw new Error(msg)
  }
  return parsed as T
}

/** Direct signed JSON caller for /api/mobile/* endpoints (e.g. /api/mobile/ops-board, /api/mobile/games/catalog). */
export async function mobileApiJson<T = any>(
  computer: SavedComputer,
  identity: PhoneIdentity,
  mobilePath: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const base = gatewayBaseUrl(computer.server)
  if (base === null) throw new Error('Invalid server address')
  const { pathname, search } = normalizeUpstreamPath(mobilePath)
  const method = (init.method ?? 'GET').toUpperCase()
  const headers = new Headers(init.headers)
  if (!headers.has('Accept')) headers.set('Accept', 'application/json')
  const signed = mobileAuthHeaders({ identity, computer, method, pathname })
  for (const [k, v] of Object.entries(signed)) headers.set(k, v)

  const timeoutMs = init.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const controller = typeof AbortController === 'function' ? new AbortController() : undefined
  const timer = controller && !init.signal ? setTimeout(() => controller.abort(), timeoutMs) : undefined
  try {
    const res = await fetch(`${base}${pathname}${search}`, {
      ...init,
      method,
      headers,
      signal: init.signal ?? controller?.signal,
    })
    const text = await res.text()
    let parsed: any = null
    try { parsed = text ? JSON.parse(text) : null } catch { /* fall through */ }
    if (!res.ok) {
      const msg = typeof parsed?.error === 'string'
        ? parsed.error
        : typeof parsed?.error?.message === 'string'
          ? parsed.error.message
          : `HTTP ${res.status}`
      throw new Error(msg)
    }
    return parsed as T
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/** Single-hop signed DSH Connection RPC caller via POST /api/mobile/rpc/<channel>. */
export async function mobileRpcCall<T = any>(
  computer: SavedComputer,
  identity: PhoneIdentity,
  channel: string,
  endpoint: string,
  payload: Record<string, unknown> = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  const base = gatewayBaseUrl(computer.server)
  if (base === null) throw new Error('Invalid server address')
  const cleanChannel = channel.replace(/^\/+|\/+$/g, '')
  const pathname = `/api/mobile/rpc/${encodeURIComponent(cleanChannel)}`
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...mobileAuthHeaders({ identity, computer, method: 'POST', pathname }),
  }
  const controller = typeof AbortController === 'function' ? new AbortController() : undefined
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined
  try {
    const res = await fetch(`${base}${pathname}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ endpoint, payload }),
      signal: controller?.signal,
    })
    const text = await res.text()
    let parsed: any = null
    try { parsed = text ? JSON.parse(text) : null } catch { /* fall through */ }
    if (!res.ok || parsed?.ok !== true) {
      const msg = typeof parsed?.error?.message === 'string'
        ? parsed.error.message
        : typeof parsed?.error === 'string'
          ? parsed.error
          : `HTTP ${res.status}`
      throw new Error(msg)
    }
    return parsed.value as T
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}
