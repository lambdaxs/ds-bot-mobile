import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { mobileApiJson } from '../api.ts'
import type { NativePluginProps } from '../registry.ts'
import { type as typeScale, useTheme } from '../../ui/tokens.ts'
import { ChevronRightIcon } from '../../ui/icons.tsx'

interface CheckResult {
  label: string
  ok: boolean
  detail?: string
}

interface OpsProject {
  id: string
  name: string
  kind: string
  where: string
  owner: string
  what: string
  state: 'ok' | 'bad' | 'gone' | string
  results: CheckResult[]
}

interface OpsSnapshot {
  ok: boolean
  generatedAt: string | null
  tookMs: number
  cached?: boolean
  summary: { ok: number; bad: number; gone: number; external: number }
  kinds?: Record<string, string>
  projects: OpsProject[]
}

type FilterKey = 'all' | 'bad' | 'self' | 'infra' | 'external' | 'gone'

const CACHE_KEY_PREFIX = 'dsbot.opsboard.v1.'
const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'bad', label: '异常' },
  { key: 'self', label: '自建项目' },
  { key: 'infra', label: '基础设施' },
  { key: 'external', label: '外部服务' },
  { key: 'gone', label: '已停用' },
]

const KIND_LABELS: Record<string, string> = {
  self: '自建项目',
  infra: '基础设施',
  external: '外部服务',
  gone: '已停用',
}

function formatClock(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export function OpsBoardPlugin({ computer, identity, refreshSeq }: NativePluginProps) {
  const { p, dark } = useTheme()
  const [data, setData] = useState<OpsSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [probing, setProbing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<FilterKey>('all')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const mountedRef = useRef(true)
  const prevRefreshRef = useRef(refreshSeq)

  const cacheKey = `${CACHE_KEY_PREFIX}${computer.hostDeviceId.replace(/[^a-zA-Z0-9._-]/g, '_')}`

  // Hydrate last known snapshot immediately so screen opens in 0ms.
  useEffect(() => {
    mountedRef.current = true
    void (async () => {
      try {
        const storage = await import('../../storage')
        const raw = await storage.getItemAsync(cacheKey)
        if (raw && mountedRef.current) {
          const parsed = JSON.parse(raw) as OpsSnapshot
          if (parsed && Array.isArray(parsed.projects)) {
            setData(parsed)
            setLoading(false)
          }
        }
      } catch { /* best-effort cache */ }
    })()
    return () => { mountedRef.current = false }
  }, [cacheKey])

  const load = useCallback(async (force: boolean) => {
    setError(null)
    if (force) setProbing(true)
    try {
      const path = force ? '/api/mobile/ops-board?force=1' : '/api/mobile/ops-board'
      const snap = await mobileApiJson<OpsSnapshot>(computer, identity, path, { timeoutMs: 120_000 })
      if (!mountedRef.current) return
      setData(snap)
      // Auto-expand any unhealthy project so issues are visible immediately.
      const nextExpanded: Record<string, boolean> = {}
      for (const proj of snap.projects ?? []) {
        if (proj.state === 'bad') nextExpanded[proj.id] = true
      }
      if (Object.keys(nextExpanded).length > 0) {
        setExpanded(prev => ({ ...nextExpanded, ...prev }))
      }
      try {
        const storage = await import('../../storage')
        await storage.setItemAsync(cacheKey, JSON.stringify(snap))
      } catch { /* ignore */ }
    } catch (err) {
      if (!mountedRef.current) return
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (mountedRef.current) {
        setLoading(false)
        setProbing(false)
      }
    }
  }, [computer, identity, cacheKey])

  useEffect(() => {
    void load(false)
  }, [load])

  useEffect(() => {
    if (refreshSeq !== prevRefreshRef.current) {
      prevRefreshRef.current = refreshSeq
      void load(true)
    }
  }, [refreshSeq, load])

  const projects = useMemo(() => {
    const list = data?.projects ?? []
    const filtered = list.filter(proj => {
      if (filter === 'all') return true
      if (filter === 'bad') return proj.state === 'bad'
      return proj.kind === filter
    })
    // Surface unhealthy projects at the top within the filtered view.
    return [...filtered].sort((a, b) => {
      const rank = (s: string) => (s === 'bad' ? 0 : s === 'ok' ? 1 : 2)
      return rank(a.state) - rank(b.state)
    })
  }, [data, filter])

  const toggle = (id: string) => setExpanded(prev => ({ ...prev, [id]: !prev[id] }))

  const stateColor = (state: string, kind: string) => {
    if (state === 'bad') return p.danger
    if (state === 'gone' || kind === 'gone') return p.ink3
    if (kind === 'external') return '#3b82f6'
    return p.green
  }

  const stateLabel = (state: string, kind: string) => {
    if (state === 'bad') return '异常'
    if (state === 'gone' || kind === 'gone') return '已停用'
    if (kind === 'external') return '外部正常'
    return '正常'
  }

  const canvas = dark ? p.main : p.sidebar

  if (loading && data === null) {
    return (
      <View style={[styles.center, { backgroundColor: canvas }]}>
        <ActivityIndicator color={p.accent} />
        <Text style={[typeScale.small, { color: p.ink3, marginTop: 10 }]}>正在实地探测所有服务…</Text>
      </View>
    )
  }

  const summary = data?.summary ?? { ok: 0, bad: 0, gone: 0, external: 0 }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: canvas }}
      contentContainerStyle={{ padding: 14, paddingBottom: 32, gap: 12 }}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl refreshing={probing} onRefresh={() => void load(true)} tintColor={p.accent} colors={[p.accent]} />
      }
    >
      {/* Summary metrics */}
      <View style={styles.statsRow}>
        <Pressable onPress={() => setFilter('all')} style={[styles.statCard, { backgroundColor: p.card, borderColor: p.line }]}>
          <Text style={[styles.statNum, { color: p.green }]}>{summary.ok}</Text>
          <Text style={[styles.statLabel, { color: p.ink2 }]}>正常</Text>
        </Pressable>
        <Pressable onPress={() => setFilter('bad')} style={[styles.statCard, { backgroundColor: p.card, borderColor: summary.bad > 0 ? p.danger : p.line }]}>
          <Text style={[styles.statNum, { color: summary.bad > 0 ? p.danger : p.ink3 }]}>{summary.bad}</Text>
          <Text style={[styles.statLabel, { color: p.ink2 }]}>异常</Text>
        </Pressable>
        <Pressable onPress={() => setFilter('external')} style={[styles.statCard, { backgroundColor: p.card, borderColor: p.line }]}>
          <Text style={[styles.statNum, { color: '#3b82f6' }]}>{summary.external}</Text>
          <Text style={[styles.statLabel, { color: p.ink2 }]}>外部</Text>
        </Pressable>
        <Pressable onPress={() => setFilter('gone')} style={[styles.statCard, { backgroundColor: p.card, borderColor: p.line }]}>
          <Text style={[styles.statNum, { color: p.ink3 }]}>{summary.gone}</Text>
          <Text style={[styles.statLabel, { color: p.ink2 }]}>停用</Text>
        </Pressable>
      </View>

      {/* Probe timestamp + live refresh button */}
      <View style={styles.metaBar}>
        <Text style={[typeScale.small, { color: p.ink3, flex: 1 }]} numberOfLines={1}>
          {probing
            ? '正在重新探测服务状态…'
            : data?.generatedAt
              ? `上次探测 ${formatClock(data.generatedAt)} · 耗时 ${(data.tookMs / 1000).toFixed(1)}s${data.cached ? '（缓存）' : ''}`
              : '下拉可执行实地探测'}
        </Text>
        <Pressable
          accessibilityRole="button"
          disabled={probing}
          onPress={() => void load(true)}
          style={({ pressed }) => [
            styles.probeBtn,
            { backgroundColor: `${p.accent}18`, opacity: probing || pressed ? 0.6 : 1 },
          ]}
        >
          <Text style={{ fontSize: 12, fontWeight: '600', color: p.accent }}>
            {probing ? '探测中…' : '实地探测'}
          </Text>
        </Pressable>
      </View>

      {error !== null ? (
        <View style={[styles.errorBanner, { backgroundColor: p.card, borderColor: p.danger }]}>
          <Text style={[typeScale.small, { color: p.danger, flex: 1 }]}>{error}</Text>
          <Pressable onPress={() => void load(true)}>
            <Text style={[typeScale.small, { color: p.accent, fontWeight: '600' }]}>重试</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Filter pills */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
        {FILTERS.map(item => {
          const active = filter === item.key
          const count = item.key === 'all'
            ? (data?.projects.length ?? 0)
            : item.key === 'bad'
              ? summary.bad
              : (data?.projects.filter(pr => pr.kind === item.key).length ?? 0)
          return (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              onPress={() => setFilter(item.key)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? p.accent : p.card,
                  borderColor: active ? p.accent : p.line,
                },
              ]}
            >
              <Text style={{ fontSize: 13, fontWeight: active ? '600' : '500', color: active ? p.accentInk : p.ink2 }}>
                {item.label} {count}
              </Text>
            </Pressable>
          )
        })}
      </ScrollView>

      {/* Project list */}
      {projects.length === 0 ? (
        <View style={styles.empty}>
          <Text style={[typeScale.small, { color: p.ink3 }]}>该分类下没有项目</Text>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {projects.map(proj => {
            const open = expanded[proj.id] === true
            const color = stateColor(proj.state, proj.kind)
            const failedCount = proj.results.filter(r => !r.ok).length
            return (
              <View key={proj.id} style={[styles.card, { backgroundColor: p.card, borderColor: proj.state === 'bad' ? `${p.danger}66` : p.line }]}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => toggle(proj.id)}
                  style={({ pressed }) => [styles.cardHead, pressed && { backgroundColor: p.hover }]}
                >
                  <View style={[styles.dot, { backgroundColor: color }]} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={[typeScale.rowName, { color: p.ink, fontWeight: '600', flexShrink: 1 }]} numberOfLines={1}>
                        {proj.name}
                      </Text>
                      <View style={[styles.badge, { backgroundColor: `${color}1c` }]}>
                        <Text style={{ fontSize: 11, fontWeight: '600', color }}>{stateLabel(proj.state, proj.kind)}</Text>
                      </View>
                    </View>
                    <Text style={[typeScale.small, { color: p.ink3, marginTop: 2 }]} numberOfLines={1}>
                      {[KIND_LABELS[proj.kind] ?? proj.kind, proj.where, proj.owner ? `负责：${proj.owner}` : ''].filter(Boolean).join(' · ')}
                      {failedCount > 0 ? ` · ${failedCount} 项失败` : proj.results.length > 0 ? ` · ${proj.results.length} 项通过` : ''}
                    </Text>
                  </View>
                  <View style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}>
                    <ChevronRightIcon size={16} color={p.ink3} />
                  </View>
                </Pressable>

                {open ? (
                  <View style={[styles.cardBody, { borderTopColor: p.line }]}>
                    {proj.what ? (
                      <Text style={[typeScale.small, { color: p.ink2, lineHeight: 19, marginBottom: 8 }]}>{proj.what}</Text>
                    ) : null}
                    {proj.results.length > 0 ? (
                      <View style={{ gap: 6 }}>
                        {proj.results.map((r, idx) => (
                          <View key={`${proj.id}-${idx}`} style={styles.checkRow}>
                            <Text style={{ fontSize: 13, fontWeight: '700', color: r.ok ? p.green : p.danger, width: 16 }}>
                              {r.ok ? '✓' : '✕'}
                            </Text>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={{ fontSize: 13, color: p.ink }} numberOfLines={2}>{r.label}</Text>
                              {r.detail ? (
                                <Text style={{ fontSize: 12, color: r.ok ? p.ink3 : p.danger, marginTop: 1 }}>{r.detail}</Text>
                              ) : null}
                            </View>
                          </View>
                        ))}
                      </View>
                    ) : (
                      <Text style={[typeScale.small, { color: p.ink3 }]}>无探测项</Text>
                    )}
                  </View>
                ) : null}
              </View>
            )
          })}
        </View>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  statsRow: { flexDirection: 'row', gap: 8 },
  statCard: { flex: 1, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, paddingVertical: 12, paddingHorizontal: 8, alignItems: 'center' },
  statNum: { fontSize: 22, fontWeight: '700', fontVariant: ['tabular-nums'] },
  statLabel: { fontSize: 12, marginTop: 2 },
  metaBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 2 },
  probeBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  errorBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
  empty: { paddingVertical: 48, alignItems: 'center' },
  card: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 13 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  badge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  cardBody: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, paddingVertical: 12 },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
})
