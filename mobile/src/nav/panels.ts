import { signGatewayRequest } from '../../../link/src/index.ts'
import type { PhoneIdentity, SavedComputer } from '../store.ts'

export type PanelIconKind = 'book' | 'chart' | 'games' | 'cloud' | 'activity' | 'music' | 'terminal' | 'folder' | 'globe' | 'sparkles' | 'grid'
export type PanelEnterMode = 'shell' | 'direct' | 'legacy'

export interface Panel {
  id: string
  pkg?: string
  version?: string
  label: string
  desc: string
  icon: PanelIconKind
  tint: string
  order?: number
  /** Server plugin API contract version (used to negotiate native vs micro-shell fallback). */
  apiVersion?: number
  /** Minimum native plugin version required by server; higher values auto-fallback to micro-shell. */
  minNativeVersion?: number
  /** Pure standalone path (e.g. /home/) that can be loaded directly without even the micro-shell. */
  directPath?: string
  /** Content hash of the plugin's lib/client.js bundle for cache busting. */
  bundleHash?: string
}

const KNOWN_ICONS = new Set<PanelIconKind>(['book', 'chart', 'games', 'cloud', 'activity', 'music', 'terminal', 'folder', 'globe', 'sparkles', 'grid'])
const FALLBACK_TINTS = ['#3b82f6', '#10b981', '#8b5cf6', '#0ea5e9', '#f59e0b', '#ec4899', '#6366f1', '#14b8a6']
const CACHE_PREFIX = 'dsbot.panels.v2.'
const FETCH_TIMEOUT_MS = 10_000

/** Derive the HTTPS/HTTP gateway origin from the paired computer's relay WebSocket URL. */
export function gatewayBaseUrl(serverUrl?: string | null): string | null {
  if (typeof serverUrl !== 'string') return null
  const raw = serverUrl.trim()
  if (!/^wss?:\/\/[^\s]+$/i.test(raw)) return null
  try {
    const parsed = new URL(raw)
    parsed.protocol = parsed.protocol === 'wss:' ? 'https:' : 'http:'
    parsed.search = ''
    parsed.hash = ''
    const path = parsed.pathname.replace(/\/+$/, '')
    const stripped = path.endsWith('/v1/link') ? path.slice(0, -'/v1/link'.length) : path
    parsed.pathname = stripped || '/'
    return parsed.toString().replace(/\/+$/, '')
  } catch {
    return null
  }
}

export function mobileAuthHeaders(input: {
  identity: Pick<PhoneIdentity, 'deviceId' | 'privateKey'>
  computer: Pick<SavedComputer, 'hostKey'>
  method: string
  pathname: string
  timestamp?: number
  nonce?: string
}): Record<string, string> {
  const proof = signGatewayRequest({
    privateKey: input.identity.privateKey,
    hostKey: input.computer.hostKey,
    deviceId: input.identity.deviceId,
    method: input.method,
    pathname: input.pathname,
    timestamp: input.timestamp,
    nonce: input.nonce,
  })
  return {
    'X-DS-Device': proof.device,
    'X-DS-Timestamp': proof.timestamp,
    'X-DS-Nonce': proof.nonce,
    'X-DS-Signature': proof.signature,
  }
}

function hashIndex(text: string): number {
  let hash = 0
  for (let i = 0; i < text.length; i += 1) hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0
  return Math.abs(hash) % FALLBACK_TINTS.length
}

function isSafeDirectPath(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const s = value.trim()
  return s.startsWith('/') && !s.startsWith('//') && !s.includes('..')
}

export function normalizePanels(input: unknown): Panel[] {
  if (!Array.isArray(input)) return []
  const out: Panel[] = []
  const seen = new Set<string>()
  for (const raw of input) {
    if (raw === null || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    const id = typeof item.id === 'string' ? item.id.trim() : ''
    if (id === '' || seen.has(id)) continue
    seen.add(id)
    const label = typeof item.label === 'string' && item.label.trim() !== '' ? item.label.trim() : id
    const desc = typeof item.desc === 'string' ? item.desc.trim() : ''
    const rawIcon = typeof item.icon === 'string' ? (item.icon.trim() as PanelIconKind) : 'grid'
    const icon: PanelIconKind = KNOWN_ICONS.has(rawIcon) ? rawIcon : 'grid'
    const tint = typeof item.tint === 'string' && /^#[0-9a-f]{3,8}$/i.test(item.tint.trim())
      ? item.tint.trim()
      : FALLBACK_TINTS[hashIndex(id)]
    const order = typeof item.order === 'number' && Number.isFinite(item.order) ? item.order : 100
    const pkg = typeof item.pkg === 'string' && item.pkg.trim() !== '' ? item.pkg.trim() : undefined
    const version = typeof item.version === 'string' && item.version.trim() !== '' ? item.version.trim() : undefined
    const apiVersion = typeof item.apiVersion === 'number' && Number.isInteger(item.apiVersion) && item.apiVersion >= 1
      ? item.apiVersion
      : 1
    const minNativeVersion = typeof item.minNativeVersion === 'number' && Number.isInteger(item.minNativeVersion) && item.minNativeVersion >= 1
      ? item.minNativeVersion
      : 1
    const directPath = isSafeDirectPath(item.directPath) ? item.directPath.trim() : undefined
    const bundleHash = typeof item.bundleHash === 'string' && item.bundleHash.trim() !== '' ? item.bundleHash.trim() : undefined
    out.push({
      id,
      label,
      desc,
      icon,
      tint,
      order,
      apiVersion,
      minNativeVersion,
      ...(pkg ? { pkg } : {}),
      ...(version ? { version } : {}),
      ...(directPath ? { directPath } : {}),
      ...(bundleHash ? { bundleHash } : {}),
    })
  }
  out.sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || a.label.localeCompare(b.label))
  return out
}

function cacheKeyOf(hostDeviceId: string): string {
  return `${CACHE_PREFIX}${hostDeviceId.replace(/[^a-zA-Z0-9._-]/g, '_')}`
}

export async function readCachedPanels(hostDeviceId?: string | null): Promise<Panel[]> {
  if (!hostDeviceId) return []
  try {
    const SecureStore = await import('../storage')
    const raw = await SecureStore.getItemAsync(cacheKeyOf(hostDeviceId))
    if (!raw) return []
    return normalizePanels(JSON.parse(raw))
  } catch {
    return []
  }
}

async function writeCachedPanels(hostDeviceId: string, panels: Panel[]): Promise<void> {
  try {
    const SecureStore = await import('../storage')
    await SecureStore.setItemAsync(cacheKeyOf(hostDeviceId), JSON.stringify(panels))
  } catch { /* cache is best-effort */ }
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = FETCH_TIMEOUT_MS): Promise<Response> {
  const controller = typeof AbortController === 'function' ? new AbortController() : undefined
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined
  try {
    return await fetch(url, { ...init, signal: controller?.signal })
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/** Dynamically fetch installed DSH plugin panels from the paired server. */
export async function fetchDynamicPanels(
  computer: SavedComputer,
  identity: PhoneIdentity,
): Promise<Panel[]> {
  const base = gatewayBaseUrl(computer.server)
  if (base === null) throw new Error('Invalid server address')
  const pathname = '/api/mobile/panels'
  const url = `${base}${pathname}`
  const headers = {
    Accept: 'application/json',
    ...mobileAuthHeaders({ identity, computer, method: 'GET', pathname }),
  }
  const res = await fetchWithTimeout(url, { method: 'GET', headers })
  const text = await res.text()
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch { /* fall through */ }
  if (!res.ok || parsed?.ok !== true) {
    const msg = typeof parsed?.error === 'string' ? parsed.error : `HTTP ${res.status}`
    throw new Error(msg)
  }
  const panels = normalizePanels(parsed.panels)
  await writeCachedPanels(computer.hostDeviceId, panels)
  return panels
}

/** Build the direct Pure Micro-Shell or Direct Target URL (used when the WebView cookie is already warm). */
export function panelWarmUrl(
  base: string,
  panelId: string,
  opts?: { mode?: PanelEnterMode; target?: string; theme?: 'dark' | 'light' },
): string {
  const mode = opts?.mode ?? 'shell'
  const theme = opts?.theme === 'dark' ? 'dark' : 'light'
  if (mode === 'direct' && isSafeDirectPath(opts?.target)) {
    return `${base}${opts!.target!.trim()}`
  }
  if (mode === 'legacy') return `${base}/`
  return `${base}/api/mobile/panel/${encodeURIComponent(panelId)}?theme=${theme}`
}

/** Mint a one-time authenticated WebView entry URL for a plugin panel without Basic Auth or manual tokens. */
export async function requestPanelEnterUrl(
  computer: SavedComputer,
  identity: PhoneIdentity,
  panelId: string,
  opts?: { mode?: PanelEnterMode; target?: string; theme?: 'dark' | 'light' },
): Promise<{ url: string; base: string }> {
  const base = gatewayBaseUrl(computer.server)
  if (base === null) throw new Error('Invalid server address')
  const pathname = '/api/mobile/ticket'
  const headers = {
    Accept: 'application/json',
    ...mobileAuthHeaders({ identity, computer, method: 'POST', pathname }),
  }
  const res = await fetchWithTimeout(`${base}${pathname}`, { method: 'POST', headers })
  const text = await res.text()
  let parsed: any = null
  try { parsed = JSON.parse(text) } catch { /* fall through */ }
  if (!res.ok || parsed?.ok !== true || typeof parsed?.ticket !== 'string' || parsed.ticket === '') {
    const msg = typeof parsed?.error === 'string' ? parsed.error : `HTTP ${res.status}`
    throw new Error(msg)
  }
  const query = new URLSearchParams({
    ticket: parsed.ticket,
    panel: panelId,
    mode: opts?.mode ?? 'shell',
    theme: opts?.theme === 'dark' ? 'dark' : 'light',
  })
  if (opts?.target && isSafeDirectPath(opts.target)) {
    query.set('target', opts.target.trim())
  }
  return { url: `${base}/api/mobile/enter?${query.toString()}`, base }
}
