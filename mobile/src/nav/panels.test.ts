import assert from 'node:assert/strict'
import { createHmac, createPrivateKey, createPublicKey, diffieHellman } from 'node:crypto'
import { test } from 'node:test'
import { deviceIdFor, fromBase64Url, generateKeyPair } from '../../../link/src/index.ts'
import { gatewayBaseUrl, mobileAuthHeaders, normalizePanels, panelWarmUrl } from './panels.ts'

const X25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b656e04220420', 'hex')
const X25519_SPKI_PREFIX = Buffer.from('302a300506032b656e032100', 'hex')

test('gatewayBaseUrl derives https/http gateway origin from relay WebSocket URLs', () => {
  assert.equal(gatewayBaseUrl('wss://bot.xsdota.com/v1/link'), 'https://bot.xsdota.com')
  assert.equal(gatewayBaseUrl('wss://bot.xsdota.com/sub/v1/link/'), 'https://bot.xsdota.com/sub')
  assert.equal(gatewayBaseUrl('ws://192.168.31.10:8099/v1/link'), 'http://192.168.31.10:8099')
  assert.equal(gatewayBaseUrl('demo'), null)
  assert.equal(gatewayBaseUrl(null), null)
})

test('mobileAuthHeaders signature matches Node native X25519 diffieHellman + HMAC-SHA256', () => {
  const host = generateKeyPair()
  const phone = generateKeyPair()
  const phoneId = deviceIdFor(phone.publicKey)
  const ts = 1795400000000
  const nonce = 'test-nonce-123456'

  const headers = mobileAuthHeaders({
    identity: { deviceId: phoneId, privateKey: phone.privateKey },
    computer: { hostKey: host.publicKey },
    method: 'GET',
    pathname: '/api/mobile/panels',
    timestamp: ts,
    nonce,
  })

  // Verify on server side using Node built-in node:crypto (exact logic used by mobile-bridge.mjs)
  const hostPriv = createPrivateKey({
    key: Buffer.concat([X25519_PKCS8_PREFIX, Buffer.from(fromBase64Url(host.privateKey))]),
    format: 'der',
    type: 'pkcs8',
  })
  const phonePub = createPublicKey({
    key: Buffer.concat([X25519_SPKI_PREFIX, Buffer.from(fromBase64Url(phone.publicKey))]),
    format: 'der',
    type: 'spki',
  })
  const shared = diffieHellman({ privateKey: hostPriv, publicKey: phonePub })
  const expected = createHmac('sha256', shared)
    .update(`dsbot-mobile-v1\nGET\n/api/mobile/panels\n${phoneId}\n${ts}\n${nonce}`)
    .digest('base64url')

  assert.equal(headers['X-DS-Device'], phoneId)
  assert.equal(headers['X-DS-Timestamp'], String(ts))
  assert.equal(headers['X-DS-Nonce'], nonce)
  assert.equal(headers['X-DS-Signature'], expected)
})

test('normalizePanels sorts by order, deduplicates ids, and falls back safely for unknown icons/tints', () => {
  const panels = normalizePanels([
    { id: 'games', label: '游戏库', desc: '冰雪友情', icon: 'games', tint: '#8b5cf6', order: 35 },
    { id: 'custom-new', label: '新插件', desc: '动态装的', icon: 'unknown-icon', tint: 'not-a-hex', order: 10 },
    { id: 'games', label: '重复忽略', desc: '', icon: 'book', tint: '#000', order: 1 },
  ])
  assert.equal(panels.length, 2)
  assert.equal(panels[0].id, 'custom-new')
  assert.equal(panels[0].icon, 'grid')
  assert.match(panels[0].tint, /^#[0-9a-f]{6}$/i)
  assert.equal(panels[1].id, 'games')
  assert.equal(panels[1].apiVersion, 1)
  assert.equal(panels[1].minNativeVersion, 1)
})

test('normalizePanels preserves contract metadata and sanitizes unsafe directPath', () => {
  const panels = normalizePanels([
    { id: 'home-dashboard', label: '家庭看板', apiVersion: 2, minNativeVersion: 2, directPath: '/home/', bundleHash: 'abc123' },
    { id: 'bad-path', label: 'Bad', directPath: '//evil.com/x' },
    { id: 'traversal', label: 'Bad2', directPath: '/home/../etc' },
  ])
  assert.equal(panels.find(p => p.id === 'home-dashboard')?.apiVersion, 2)
  assert.equal(panels.find(p => p.id === 'home-dashboard')?.minNativeVersion, 2)
  assert.equal(panels.find(p => p.id === 'home-dashboard')?.directPath, '/home/')
  assert.equal(panels.find(p => p.id === 'home-dashboard')?.bundleHash, 'abc123')
  assert.equal(panels.find(p => p.id === 'bad-path')?.directPath, undefined)
  assert.equal(panels.find(p => p.id === 'traversal')?.directPath, undefined)
})

test('panelWarmUrl builds pure micro-shell and direct target URLs cleanly', () => {
  assert.equal(
    panelWarmUrl('https://bot.xsdota.com', 'games', { mode: 'shell', theme: 'dark' }),
    'https://bot.xsdota.com/api/mobile/panel/games?theme=dark',
  )
  assert.equal(
    panelWarmUrl('https://bot.xsdota.com', 'home-dashboard', { mode: 'direct', target: '/home/', theme: 'light' }),
    'https://bot.xsdota.com/home/',
  )
})
