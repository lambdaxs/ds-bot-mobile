import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Bot, TeamState } from '../connection.ts'
import {
  applyTailFallbacks,
  extractTailFromItems,
  fetchBotTailFromParts,
  hasValidLastAt,
  needsTailFallback,
  sortTimestampOf,
  tailCacheKey,
  type BotTail,
  type TailChatCursor,
} from './tail-fallback.ts'

test('sortTimestampOf falls back to createdAt when lastAt is 0 or missing', () => {
  assert.equal(hasValidLastAt(0), false)
  assert.equal(hasValidLastAt(undefined), false)
  assert.equal(hasValidLastAt(NaN), false)
  assert.equal(hasValidLastAt(1795603313039), true)

  assert.equal(sortTimestampOf({ lastAt: 0, createdAt: 1792979405658 }), 1792979405658)
  assert.equal(sortTimestampOf({ lastAt: undefined, createdAt: 1792979405658 }), 1792979405658)
  assert.equal(sortTimestampOf({ lastAt: 1795603313039, createdAt: 1792979405658 }), 1795603313039)
  assert.equal(sortTimestampOf({ lastAt: 0, createdAt: 0 }), 0)

  // Real regression scenario: 包打听 with recovered lastAt ranks above older bots,
  // and even before recovery (lastAt: 0) does not sink below an older createdAt.
  const rows = [
    { id: 'older', lastAt: 1792984818861, createdAt: 1792940414840 },
    { id: 'baodating-recovered', lastAt: 1795603313039, createdAt: 1792979405658 },
    { id: 'baodating-zero', lastAt: 0, createdAt: 1792979405658 },
    { id: 'ancient', lastAt: 1792900000000, createdAt: 1792800000000 },
  ]
  rows.sort((a, b) => sortTimestampOf(b) - sortTimestampOf(a))
  assert.deepEqual(rows.map(r => r.id), ['baodating-recovered', 'older', 'baodating-zero', 'ancient'])
})

test('needsTailFallback only triggers for visible bots with invalid lastAt and archived parts', () => {
  const base: Bot = { id: 'b1', name: '包打听', sessionId: 's-new', parts: ['s-0', 's-1'] }
  assert.equal(needsTailFallback({ ...base, lastAt: 0, preview: '' }), true)
  assert.equal(needsTailFallback({ ...base, lastAt: undefined, preview: '' }), true)
  assert.equal(needsTailFallback({ ...base, lastAt: 1795603313039, preview: 'ok' }), false)
  assert.equal(needsTailFallback({ ...base, lastAt: 0, parts: [] }), false)
  assert.equal(needsTailFallback({ ...base, lastAt: 0, hidden: true }), false)
})

test('extractTailFromItems skips non-previewable items and normalizes whitespace', () => {
  const tail = extractTailFromItems([
    { kind: 'user', time: 1000, text: 'hello' },
    { kind: 'bot', time: 2000, text: '  有，但不在 GitHub 上\n\n框架主仓在 GitCode  ' },
    { kind: 'steps', time: 2100, text: 'tool call' },
    { kind: 'divider', time: 2200, text: '' },
  ])
  assert.deepEqual(tail, { lastAt: 2000, preview: '有，但不在 GitHub 上 框架主仓在 GitCode' })

  const viewTail = extractTailFromItems([
    { kind: 'view', time: 3000, title: 'RNOH 调研报告' },
  ])
  assert.deepEqual(viewTail, { lastAt: 3000, preview: 'RNOH 调研报告' })

  assert.equal(extractTailFromItems([{ kind: 'divider', time: 2200, text: '' }]), undefined)
})

test('fetchBotTailFromParts starts from the newest archived part and walks backwards if needed', async () => {
  const seenCursors: TailChatCursor[] = []
  const tail = await fetchBotTailFromParts(async cursor => {
    seenCursors.push(cursor)
    if (cursor.part === 1) {
      return { items: [{ kind: 'divider', time: 2000 }], cursor: { part: 0 } }
    }
    return {
      items: [{ kind: 'bot', time: 1795603313039, text: '上一历史段里的回复' }],
      cursor: null,
    }
  }, 2)

  assert.deepEqual(seenCursors, [{ part: 1 }, { part: 0 }])
  assert.deepEqual(tail, { lastAt: 1795603313039, preview: '上一历史段里的回复' })
})

test('fetchBotTailFromParts returns null when all archived parts have no previewable items', async () => {
  const seenCursors: TailChatCursor[] = []
  const tail = await fetchBotTailFromParts(async cursor => {
    seenCursors.push(cursor)
    return { items: [{ kind: 'divider', time: 1000 }], cursor: cursor.part > 0 ? { part: cursor.part - 1 } : null }
  }, 2)

  assert.deepEqual(seenCursors, [{ part: 1 }, { part: 0 }])
  assert.equal(tail, null)
})

test('applyTailFallbacks fills cached tail, calls onMissing once per uncached key, and yields to real host lastAt', () => {
  const bot: Bot = {
    id: 'b-bdt',
    name: '包打听',
    sessionId: 's-new',
    parts: ['s-0', 's-1'],
    lastAt: 0,
    preview: '',
  }
  const team: TeamState = { revision: 1, bots: [bot], questions: {} }
  const cache = new Map<string, BotTail | null>()
  const missing: string[] = []

  const first = applyTailFallbacks(team, 'h1', cache, (_b, key) => missing.push(key))
  assert.equal(first, team)
  assert.deepEqual(missing, [tailCacheKey('h1', bot)])

  cache.set(tailCacheKey('h1', bot), { lastAt: 1795603313039, preview: '有，但不在 GitHub 上' })
  const filled = applyTailFallbacks(team, 'h1', cache)
  assert.equal(filled.bots[0]?.lastAt, 1795603313039)
  assert.equal(filled.bots[0]?.preview, '有，但不在 GitHub 上')

  // Once the host reports a real reply in the new part, host truth wins over cache.
  const hostUpdated: TeamState = {
    revision: 2,
    bots: [{ ...bot, lastAt: 1795609999000, preview: '新段里的新回复' }],
    questions: {},
  }
  const kept = applyTailFallbacks(hostUpdated, 'h1', cache)
  assert.equal(kept, hostUpdated)
  assert.equal(kept.bots[0]?.lastAt, 1795609999000)
  assert.equal(kept.bots[0]?.preview, '新段里的新回复')
})
