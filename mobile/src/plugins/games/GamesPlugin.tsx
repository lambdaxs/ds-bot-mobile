import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { mobileApiJson, mobileProxyFetch } from '../api.ts'
import type { NativePluginProps } from '../registry.ts'
import { type as typeScale, useTheme } from '../../ui/tokens.ts'
import { PanelMark } from '../../nav/panel-mark.tsx'

interface GameSaveInfo {
  hasSave: boolean
  rev: number
  updatedAt: string | null
  bytes: number
}

interface GameEntry {
  id: string
  title: string
  by: string
  line: string
  path: string
  save: GameSaveInfo
}

interface GamesCatalogResponse {
  ok: boolean
  games: GameEntry[]
}

const ACCENTS = ['#8b5cf6', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899']

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}

function formatUpdated(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
  if (sameDay) return `今天 ${pad(d.getHours())}:${pad(d.getMinutes())}`
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function GamesPlugin({ computer, identity, onOpenDirect, refreshSeq }: NativePluginProps) {
  const { p, dark } = useTheme()
  const [games, setGames] = useState<GameEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const mountedRef = useRef(true)
  const prevRefreshRef = useRef(refreshSeq)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const load = useCallback(async (manual = false) => {
    setError(null)
    if (manual) setRefreshing(true)
    try {
      const res = await mobileApiJson<GamesCatalogResponse>(computer, identity, '/api/mobile/games/catalog')
      if (!mountedRef.current) return
      setGames(Array.isArray(res.games) ? res.games : [])
    } catch (err) {
      if (!mountedRef.current) return
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (mountedRef.current) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [computer, identity])

  useEffect(() => {
    void load(false)
  }, [load])

  useEffect(() => {
    if (refreshSeq !== prevRefreshRef.current) {
      prevRefreshRef.current = refreshSeq
      void load(true)
    }
  }, [refreshSeq, load])

  const confirmDeleteSave = (game: GameEntry) => {
    Alert.alert(
      '清除云存档',
      `确定清除《${game.title}》的云端存档（第 ${game.save.rev} 版）吗？服务端会保留一份 .bak 备份。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '清除',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setDeletingId(game.id)
              try {
                const res = await mobileProxyFetch(
                  computer,
                  identity,
                  `/games/api/${encodeURIComponent(game.id)}/save`,
                  { method: 'DELETE' },
                )
                if (!res.ok) throw new Error(`HTTP ${res.status}`)
                await load(false)
              } catch (err) {
                Alert.alert('清除失败', err instanceof Error ? err.message : String(err))
              } finally {
                if (mountedRef.current) setDeletingId(null)
              }
            })()
          },
        },
      ],
    )
  }

  const canvas = dark ? p.main : p.sidebar

  if (loading && games.length === 0) {
    return (
      <View style={[styles.center, { backgroundColor: canvas }]}>
        <ActivityIndicator color={p.accent} />
        <Text style={[typeScale.small, { color: p.ink3, marginTop: 10 }]}>正在读取游戏库…</Text>
      </View>
    )
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: canvas }}
      contentContainerStyle={{ padding: 14, paddingBottom: 32, gap: 12 }}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={p.accent} colors={[p.accent]} />
      }
    >
      {error !== null ? (
        <View style={[styles.errorBanner, { backgroundColor: p.card, borderColor: p.danger }]}>
          <Text style={[typeScale.small, { color: p.danger, flex: 1 }]}>{error}</Text>
          <Pressable onPress={() => void load(true)}>
            <Text style={[typeScale.small, { color: p.accent, fontWeight: '600' }]}>重试</Text>
          </Pressable>
        </View>
      ) : null}

      {games.length === 0 && error === null ? (
        <View style={styles.center}>
          <Text style={[typeScale.small, { color: p.ink3 }]}>暂无可用游戏</Text>
        </View>
      ) : null}

      {games.map((game, index) => {
        const tint = ACCENTS[index % ACCENTS.length]
        const deleting = deletingId === game.id
        return (
          <View key={game.id} style={[styles.card, { backgroundColor: p.card, borderColor: p.line }]}>
            <View style={styles.cardTop}>
              <View style={[styles.iconBox, { backgroundColor: `${tint}1f` }]}>
                <PanelMark kind="games" size={26} color={tint} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 17, fontWeight: '700', color: p.ink }} numberOfLines={1}>{game.title}</Text>
                {game.by ? (
                  <Text style={[typeScale.small, { color: p.ink3, marginTop: 2 }]} numberOfLines={1}>{game.by}</Text>
                ) : null}
              </View>
            </View>

            {game.line ? (
              <Text style={[typeScale.small, { color: p.ink2, lineHeight: 20, marginTop: 10 }]}>{game.line}</Text>
            ) : null}

            {/* Cloud save pill */}
            <View style={[styles.saveRow, { backgroundColor: dark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)', borderColor: p.line }]}>
              <View style={[styles.saveDot, { backgroundColor: game.save.hasSave ? p.green : p.ink3 }]} />
              <Text style={{ fontSize: 12, color: p.ink2, flex: 1 }} numberOfLines={1}>
                {game.save.hasSave
                  ? `云存档 #${game.save.rev} · ${formatSize(game.save.bytes)}${game.save.updatedAt ? ` · ${formatUpdated(game.save.updatedAt)}` : ''}`
                  : '暂无云存档（开玩后自动同步）'}
              </Text>
              {game.save.hasSave ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={deleting}
                  onPress={() => confirmDeleteSave(game)}
                  hitSlop={6}
                >
                  <Text style={{ fontSize: 12, color: p.danger, fontWeight: '500', opacity: deleting ? 0.5 : 1 }}>
                    {deleting ? '清除中…' : '清除'}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {/* Play action */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`开始游玩 ${game.title}`}
              onPress={() => onOpenDirect(game.path, game.title)}
              style={({ pressed }) => [
                styles.playBtn,
                { backgroundColor: tint, opacity: pressed ? 0.85 : 1 },
              ]}
            >
              <Text style={{ fontSize: 15, fontWeight: '600', color: '#ffffff' }}>
                {game.save.hasSave ? '继续游玩' : '开始游玩'}
              </Text>
            </Pressable>
          </View>
        )
      })}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 64, paddingHorizontal: 24 },
  errorBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth },
  card: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, padding: 16 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBox: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  saveRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth },
  saveDot: { width: 7, height: 7, borderRadius: 4 },
  playBtn: { marginTop: 12, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
})
