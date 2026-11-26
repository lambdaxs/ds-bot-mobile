import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TeamState } from '../connection.ts'
import { parseDeepLink, resolveChatDeepLink } from './deep-link.ts'

const TEAM: TeamState = {
  revision: 1,
  bots: [
    { id: 'b-main', name: 'Main', sessionId: 's-main' },
    { id: 'b-coder', name: 'Coder', sessionId: 's-coder' },
  ],
  rooms: [
    { id: 'r-ops', name: 'Ops Team', sessionId: 's-room-ops' },
  ],
  agents: [
    { id: 'a-dsh', name: 'DSH', sessions: ['s-agent-1'] },
  ],
}

test('parseDeepLink recognizes pairing links and chat query formats', () => {
  assert.deepEqual(
    parseDeepLink('dsbot://pair?v=1&code=abc'),
    { type: 'pair', uri: 'dsbot://pair?v=1&code=abc' },
  )
  assert.deepEqual(
    parseDeepLink('dsbot://chat?kind=bot&id=b-coder'),
    { type: 'chat', kind: 'bot', id: 'b-coder' },
  )
  assert.deepEqual(
    parseDeepLink('dsbot://chat?kind=room&id=r-ops&host=d-host1'),
    { type: 'chat', kind: 'room', id: 'r-ops', host: 'd-host1' },
  )
  assert.deepEqual(
    parseDeepLink('dsbot://chat?botId=b-main'),
    { type: 'chat', kind: 'bot', id: 'b-main' },
  )
  assert.deepEqual(
    parseDeepLink('dsbot://chat?roomId=r-ops'),
    { type: 'chat', kind: 'room', id: 'r-ops' },
  )
  assert.deepEqual(
    parseDeepLink('dsbot://chat?sessionId=s-coder'),
    { type: 'session', sessionId: 's-coder' },
  )
})

test('parseDeepLink recognizes path-style bot, room/group, agent, and session links', () => {
  assert.deepEqual(
    parseDeepLink('DSBOT://bot/b-coder?host=d-mac'),
    { type: 'chat', kind: 'bot', id: 'b-coder', host: 'd-mac' },
  )
  assert.deepEqual(
    parseDeepLink('dsbot://room/r-ops'),
    { type: 'chat', kind: 'room', id: 'r-ops' },
  )
  assert.deepEqual(
    parseDeepLink('dsbot://group/r-ops'),
    { type: 'chat', kind: 'room', id: 'r-ops' },
  )
  assert.deepEqual(
    parseDeepLink('dsbot://bot/bot%20with%20space'),
    { type: 'chat', kind: 'bot', id: 'bot with space' },
  )
  assert.deepEqual(
    parseDeepLink('dsbot://session/s-room-ops'),
    { type: 'session', sessionId: 's-room-ops' },
  )
})

test('parseDeepLink safely rejects unrelated or incomplete URLs', () => {
  assert.equal(parseDeepLink(null), null)
  assert.equal(parseDeepLink(''), null)
  assert.equal(parseDeepLink('https://example.com/bot/b-1'), null)
  assert.equal(parseDeepLink('dsbot://bot/'), null)
  assert.equal(parseDeepLink('dsbot://chat'), null)
  assert.equal(parseDeepLink('dsbot://unknown/123'), null)
})

test('resolveChatDeepLink resolves direct ids and sessionIds across bots, rooms, and agents', () => {
  assert.deepEqual(
    resolveChatDeepLink({ type: 'chat', kind: 'bot', id: 'b-coder' }, null),
    { kind: 'bot', id: 'b-coder' },
  )
  assert.deepEqual(
    resolveChatDeepLink({ type: 'chat', kind: 'bot', id: 's-coder' }, TEAM),
    { kind: 'bot', id: 'b-coder' },
  )
  assert.equal(resolveChatDeepLink({ type: 'session', sessionId: 's-coder' }, null), undefined)
  assert.deepEqual(
    resolveChatDeepLink({ type: 'session', sessionId: 's-coder' }, TEAM),
    { kind: 'bot', id: 'b-coder' },
  )
  assert.deepEqual(
    resolveChatDeepLink({ type: 'session', sessionId: 's-room-ops' }, TEAM),
    { kind: 'room', id: 'r-ops' },
  )
  assert.deepEqual(
    resolveChatDeepLink({ type: 'session', sessionId: 's-agent-1' }, TEAM),
    { kind: 'agent', id: 'a-dsh' },
  )
  assert.equal(resolveChatDeepLink({ type: 'session', sessionId: 's-missing' }, TEAM), null)
})
