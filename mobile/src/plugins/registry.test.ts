import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolvePluginEngine, type NativePluginSpec } from './registry.ts'

const fakeComponent = (() => null) as unknown as NativePluginSpec['component']

const makeLookup = (specs: NativePluginSpec[]) => {
  const map = new Map(specs.map(s => [s.id, s]))
  return (id: string) => map.get(id)
}

test('resolvePluginEngine selects native when registered and contract versions match', () => {
  const lookup = makeLookup([{ id: 'music', supportedApiVersion: 1, component: fakeComponent }])
  const res = resolvePluginEngine({ id: 'music', apiVersion: 1, minNativeVersion: 1 }, { lookup })
  assert.equal(res.engine, 'native')
  assert.equal(res.reason, 'native')
  assert.equal(res.spec?.id, 'music')
})

test('resolvePluginEngine auto-falls back to Pure Micro-Shell when server bumps apiVersion', () => {
  const lookup = makeLookup([{ id: 'music', supportedApiVersion: 1, component: fakeComponent }])
  const res = resolvePluginEngine({ id: 'music', apiVersion: 2, minNativeVersion: 1 }, { lookup })
  assert.equal(res.engine, 'shell')
  assert.equal(res.reason, 'version-fallback')
})

test('resolvePluginEngine auto-falls back when minNativeVersion exceeds local support', () => {
  const lookup = makeLookup([{ id: 'ops-board', supportedApiVersion: 1, component: fakeComponent }])
  const res = resolvePluginEngine({ id: 'ops-board', apiVersion: 1, minNativeVersion: 2 }, { lookup })
  assert.equal(res.engine, 'shell')
  assert.equal(res.reason, 'version-fallback')
})

test('resolvePluginEngine honors user escape hatch to open Pure Micro-Shell web version', () => {
  const lookup = makeLookup([{ id: 'cloud-drive', supportedApiVersion: 2, component: fakeComponent }])
  const res = resolvePluginEngine({ id: 'cloud-drive', apiVersion: 1 }, { forceWeb: true, lookup })
  assert.equal(res.engine, 'shell')
  assert.equal(res.reason, 'user-web')
})

test('resolvePluginEngine opens directPath (e.g. home-dashboard -> /home/) in pure direct mode', () => {
  const lookup = makeLookup([])
  const res = resolvePluginEngine({ id: 'home-dashboard', directPath: '/home/' }, { lookup })
  assert.equal(res.engine, 'direct')
  assert.equal(res.reason, 'direct')
  assert.equal(res.directTarget, '/home/')
})

test('resolvePluginEngine opens unknown newly-installed DSH plugins in Pure Micro-Shell', () => {
  const lookup = makeLookup([])
  const res = resolvePluginEngine({ id: 'brand-new-plugin', apiVersion: 1 }, { lookup })
  assert.equal(res.engine, 'shell')
  assert.equal(res.reason, 'shell')
})

test('resolvePluginEngine honors explicit directTarget (e.g. launching a game /games/bingxue/)', () => {
  const lookup = makeLookup([{ id: 'games', supportedApiVersion: 1, component: fakeComponent }])
  const res = resolvePluginEngine({ id: 'games' }, { directTarget: '/games/bingxue/', lookup })
  assert.equal(res.engine, 'direct')
  assert.equal(res.directTarget, '/games/bingxue/')
})
