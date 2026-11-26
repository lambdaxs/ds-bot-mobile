import type { TeamState } from '../connection.ts'
import type { ChatTarget } from '../screens/TeamList.tsx'

export type ChatDeepLink =
  | { type: 'chat'; kind: 'bot' | 'room' | 'agent'; id: string; host?: string }
  | { type: 'session'; sessionId: string; host?: string }

export type DeepLinkTarget =
  | { type: 'pair'; uri: string }
  | ChatDeepLink

const SCHEME_RE = /^dsbot:\/\//i

function cleanParam(value: string | null): string | undefined {
  if (value === null) return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

function normalizeKind(raw: string | undefined): 'bot' | 'room' | 'agent' | undefined {
  if (raw === undefined) return undefined
  const lower = raw.toLowerCase()
  if (lower === 'bot' || lower === 'dm') return 'bot'
  if (lower === 'room' || lower === 'group') return 'room'
  if (lower === 'agent') return 'agent'
  return undefined
}

function decodeSegment(raw: string | undefined): string | undefined {
  if (raw === undefined || raw === '') return undefined
  try {
    const decoded = decodeURIComponent(raw).trim()
    return decoded === '' ? undefined : decoded
  } catch {
    const trimmed = raw.trim()
    return trimmed === '' ? undefined : trimmed
  }
}

/**
 * Parses an incoming `dsbot://` URL for pairing or jumping straight into a
 * single chat (bot), group chat (room), agent chat, or session.
 *
 * Supported chat formats:
 * - `dsbot://chat?kind=bot&id=<botId>[&host=<hostDeviceId>]`
 * - `dsbot://chat?kind=room&id=<roomId>[&host=<hostDeviceId>]`
 * - `dsbot://chat?botId=<botId>` / `dsbot://chat?roomId=<roomId>`
 * - `dsbot://bot/<botId>[?host=<hostDeviceId>]`
 * - `dsbot://room/<roomId>[?host=<hostDeviceId>]` (alias: `dsbot://group/<roomId>`)
 * - `dsbot://chat?sessionId=<sessionId>` / `dsbot://session/<sessionId>`
 */
export function parseDeepLink(raw: string | null | undefined): DeepLinkTarget | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!SCHEME_RE.test(trimmed)) return null

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }

  const targetHost = parsed.hostname.toLowerCase()
  if (targetHost === 'pair') {
    return { type: 'pair', uri: trimmed }
  }

  const host = cleanParam(parsed.searchParams.get('host'))
  const firstSegment = decodeSegment(parsed.pathname.replace(/^\/+/, '').split('/')[0])

  if (targetHost === 'bot' || targetHost === 'room' || targetHost === 'group' || targetHost === 'agent') {
    const kind = normalizeKind(targetHost)!
    const id = firstSegment ?? cleanParam(parsed.searchParams.get('id'))
    if (id === undefined) return null
    return { type: 'chat', kind, id, ...(host !== undefined ? { host } : {}) }
  }

  if (targetHost === 'session') {
    const sessionId = firstSegment ?? cleanParam(parsed.searchParams.get('id')) ?? cleanParam(parsed.searchParams.get('sessionId'))
    if (sessionId === undefined) return null
    return { type: 'session', sessionId, ...(host !== undefined ? { host } : {}) }
  }

  if (targetHost === 'chat') {
    const explicitBot = cleanParam(parsed.searchParams.get('botId'))
    if (explicitBot !== undefined) {
      return { type: 'chat', kind: 'bot', id: explicitBot, ...(host !== undefined ? { host } : {}) }
    }
    const explicitRoom = cleanParam(parsed.searchParams.get('roomId')) ?? cleanParam(parsed.searchParams.get('groupId'))
    if (explicitRoom !== undefined) {
      return { type: 'chat', kind: 'room', id: explicitRoom, ...(host !== undefined ? { host } : {}) }
    }
    const explicitAgent = cleanParam(parsed.searchParams.get('agentId'))
    if (explicitAgent !== undefined) {
      return { type: 'chat', kind: 'agent', id: explicitAgent, ...(host !== undefined ? { host } : {}) }
    }
    const kind = normalizeKind(cleanParam(parsed.searchParams.get('kind')) ?? cleanParam(parsed.searchParams.get('type')))
    const id = cleanParam(parsed.searchParams.get('id')) ?? firstSegment
    if (kind !== undefined && id !== undefined) {
      return { type: 'chat', kind, id, ...(host !== undefined ? { host } : {}) }
    }
    const sessionId = cleanParam(parsed.searchParams.get('sessionId')) ?? cleanParam(parsed.searchParams.get('session'))
    if (sessionId !== undefined) {
      return { type: 'session', sessionId, ...(host !== undefined ? { host } : {}) }
    }
  }

  return null
}

/**
 * Resolves a parsed chat deep link into a concrete `ChatTarget`.
 * Returns `undefined` when `target.type === 'session'` and `team` is not loaded yet,
 * and `null` when `team` is loaded but the session does not match any chat.
 */
export function resolveChatDeepLink(target: ChatDeepLink, team: TeamState | null): ChatTarget | null | undefined {
  if (target.type === 'chat') {
    if (team !== null) {
      if (target.kind === 'bot') {
        const byId = team.bots.find(bot => bot.id === target.id)
        if (byId !== undefined) return { kind: 'bot', id: byId.id }
        const bySession = team.bots.find(bot => bot.sessionId === target.id)
        if (bySession !== undefined) return { kind: 'bot', id: bySession.id }
      } else if (target.kind === 'room') {
        const byId = team.rooms?.find(room => room.id === target.id)
        if (byId !== undefined) return { kind: 'room', id: byId.id }
        const bySession = team.rooms?.find(room => room.sessionId === target.id)
        if (bySession !== undefined) return { kind: 'room', id: bySession.id }
      }
    }
    return { kind: target.kind, id: target.id }
  }

  if (team === null) return undefined
  const bot = team.bots.find(entry => entry.sessionId === target.sessionId || entry.id === target.sessionId)
  if (bot !== undefined) return { kind: 'bot', id: bot.id }
  const room = team.rooms?.find(entry => entry.sessionId === target.sessionId || entry.id === target.sessionId)
  if (room !== undefined) return { kind: 'room', id: room.id }
  const agent = team.agents?.find(entry => entry.id === target.sessionId || entry.sessions.includes(target.sessionId))
  if (agent !== undefined) return { kind: 'agent', id: agent.id }
  return null
}
