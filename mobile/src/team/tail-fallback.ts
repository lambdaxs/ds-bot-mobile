import type { Bot, TeamState } from '../connection.ts'

export interface BotTail {
  lastAt: number
  preview: string
}

export interface TailChatCursor {
  part: number
  beforeSeq?: number
}

export interface TailChatItem {
  kind: string
  time?: number
  text?: string
  title?: string
  texts?: string[]
}

export interface TailChatPage {
  items?: TailChatItem[]
  cursor?: unknown
}

// Matches ds-bot/src/host/parts.js PREVIEWABLE kinds.
const PREVIEWABLE = new Set(['bot', 'user', 'answer', 'post', 'view'])
const MAX_FALLBACK_PAGES = 4

export function hasValidLastAt(value?: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

// A bot whose host reported `lastAt: 0` (e.g. right after a context rollover into
// an empty new part) must not sink below every other row to epoch 0.
export function sortTimestampOf(item: { lastAt?: number; createdAt?: number }): number {
  if (hasValidLastAt(item.lastAt)) return item.lastAt
  if (hasValidLastAt(item.createdAt)) return item.createdAt
  return 0
}

export function needsTailFallback(bot: Bot): boolean {
  return bot.hidden !== true
    && !hasValidLastAt(bot.lastAt)
    && Array.isArray(bot.parts)
    && bot.parts.length > 0
}

export function tailCacheKey(hostId: string, bot: Bot): string {
  return `${hostId}:${bot.id}:${bot.sessionId ?? ''}:${bot.parts?.length ?? 0}`
}

function previewTextOf(item: TailChatItem): string {
  const raw = item.text ?? item.title ?? (Array.isArray(item.texts) ? item.texts.join(' ') : '')
  return String(raw).replace(/\s+/g, ' ').trim()
}

export function extractTailFromItems(items?: TailChatItem[]): BotTail | undefined {
  if (!Array.isArray(items) || items.length === 0) return undefined
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i]
    if (item === undefined || !PREVIEWABLE.has(item.kind)) continue
    if (!hasValidLastAt(item.time)) continue
    return { lastAt: item.time, preview: previewTextOf(item) }
  }
  return undefined
}

function parseArchivedCursor(cursor: unknown, partsCount: number): TailChatCursor | null {
  if (cursor === null || typeof cursor !== 'object') return null
  const part = (cursor as { part?: unknown }).part
  const beforeSeq = (cursor as { beforeSeq?: unknown }).beforeSeq
  if (typeof part !== 'number' || !Number.isInteger(part) || part < 0 || part >= partsCount) return null
  if (beforeSeq !== undefined && (typeof beforeSeq !== 'number' || !Number.isFinite(beforeSeq))) return null
  return beforeSeq === undefined ? { part } : { part, beforeSeq }
}

// Walks backwards through archived parts starting at the newest archived segment
// (`partsCount - 1`) to recover the latest visible message when the active part
// only holds rollover/handoff records.
export async function fetchBotTailFromParts(
  fetchPage: (cursor: TailChatCursor) => Promise<TailChatPage>,
  partsCount: number,
  maxPages = MAX_FALLBACK_PAGES,
): Promise<BotTail | null> {
  if (!Number.isInteger(partsCount) || partsCount <= 0) return null
  let cursor: TailChatCursor | null = { part: partsCount - 1 }
  for (let pageIndex = 0; pageIndex < maxPages && cursor !== null; pageIndex += 1) {
    const page = await fetchPage(cursor)
    const found = extractTailFromItems(page?.items)
    if (found !== undefined) return found
    const next = parseArchivedCursor(page?.cursor, partsCount)
    if (next === null || (next.part === cursor.part && next.beforeSeq === cursor.beforeSeq)) break
    cursor = next
  }
  return null
}

export function applyTailFallbacks(
  team: TeamState,
  hostId: string,
  cache: Map<string, BotTail | null>,
  onMissing?: (bot: Bot, key: string) => void,
): TeamState {
  if (!Array.isArray(team.bots)) return team
  const bots = team.bots.map(bot => {
    if (!needsTailFallback(bot)) return bot
    const key = tailCacheKey(hostId, bot)
    if (cache.has(key)) {
      const cached = cache.get(key)
      if (cached === null || cached === undefined) return bot
      const preview = typeof bot.preview === 'string' && bot.preview.trim() !== '' ? bot.preview : cached.preview
      if (bot.lastAt === cached.lastAt && bot.preview === preview) return bot
      return { ...bot, lastAt: cached.lastAt, preview }
    }
    onMissing?.(bot, key)
    return bot
  })
  return bots.every((bot, index) => bot === team.bots[index]) ? team : { ...team, bots }
}
