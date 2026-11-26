import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path, Rect } from 'react-native-svg'
import { mobileProxyJson } from '../api.ts'
import type { NativePluginProps } from '../registry.ts'
import { type as typeScale, useTheme } from '../../ui/tokens.ts'
import { PanelMark } from '../../nav/panel-mark.tsx'
import { SearchIcon } from '../../ui/icons.tsx'
import { activeLyricIndex, formatTime } from './lrc.ts'
import {
  coverSourceFor,
  cyclePlayMode,
  ensureMusicMediaToken,
  fetchMusicLibrary,
  nextTrack,
  playTrack,
  prevTrack,
  seekToSeconds,
  setMusicContext,
  togglePlayPause,
  useMusicState,
  type MusicPlayMode,
  type MusicTrack,
} from './music-store.ts'

interface SearchSong {
  id: string
  source: string
  name: string
  artist: string
  album?: string
  cover?: string
  extra?: string
}

const ACCENT = '#ec4899'
const CACHE_KEY_PREFIX = 'dsbot.music.lib.v1.'
const SOURCE_LABELS: Record<string, string> = {
  kuwo: '酷我',
  kugou: '酷狗',
  netease: '网易云',
  qq: 'QQ音乐',
  migu: '咪咕',
}
const MODE_LABELS: Record<MusicPlayMode, string> = {
  all: '列表循环',
  single: '单曲循环',
  shuffle: '随机播放',
}

function PlayIcon({ color, size = 22 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <Path d="M7 5.5v13l11-6.5z" />
    </Svg>
  )
}

function PauseIcon({ color, size = 22 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <Rect x="6" y="5" width="4" height="14" rx="1.2" />
      <Rect x="14" y="5" width="4" height="14" rx="1.2" />
    </Svg>
  )
}

function PrevIcon({ color, size = 22 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <Rect x="5.5" y="6" width="2.5" height="12" rx="1" />
      <Path d="M19 6v12l-9-6z" />
    </Svg>
  )
}

function NextIcon({ color, size = 22 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <Path d="M5 6v12l9-6z" />
      <Rect x="16" y="6" width="2.5" height="12" rx="1" />
    </Svg>
  )
}

export function MusicPlugin({ computer, identity, refreshSeq }: NativePluginProps) {
  const { p, dark } = useTheme()
  const insets = useSafeAreaInsets()
  const music = useMusicState()

  const [tab, setTab] = useState<'library' | 'search'>('library')
  const [tracks, setTracks] = useState<MusicTrack[]>(music.tracks)
  const [loading, setLoading] = useState(music.tracks.length === 0)
  const [refreshing, setRefreshing] = useState(false)
  const [enriching, setEnriching] = useState(false)
  const [filterText, setFilterText] = useState('')
  const [error, setError] = useState<string | null>(null)

  // Search & download state
  const [searchQuery, setSearchQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [searchResults, setSearchResults] = useState<SearchSong[]>([])
  const [searchError, setSearchError] = useState<string | null>(null)
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null)

  // Full-screen Now Playing modal
  const [playerOpen, setPlayerOpen] = useState(false)
  const [showLyrics, setShowLyrics] = useState(false)
  const [barWidth, setBarWidth] = useState(280)
  const lyricScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const mountedRef = useRef(true)
  const prevRefreshRef = useRef(refreshSeq)

  const cacheKey = `${CACHE_KEY_PREFIX}${computer.hostDeviceId.replace(/[^a-zA-Z0-9._-]/g, '_')}`

  useEffect(() => {
    mountedRef.current = true
    void ensureMusicMediaToken(computer, identity).catch(() => {})
    void (async () => {
      if (music.tracks.length > 0) return
      try {
        const storage = await import('../../storage')
        const raw = await storage.getItemAsync(cacheKey)
        if (raw && mountedRef.current) {
          const cached = JSON.parse(raw) as MusicTrack[]
          if (Array.isArray(cached) && cached.length > 0) {
            setTracks(cached)
            setMusicContext(computer, identity, cached)
            setLoading(false)
          }
        }
      } catch { /* ignore */ }
    })()
    return () => { mountedRef.current = false }
  }, [cacheKey, computer, identity])

  const loadLibrary = useCallback(async (manual = false) => {
    setError(null)
    if (manual) setRefreshing(true)
    try {
      await ensureMusicMediaToken(computer, identity)
      const list = await fetchMusicLibrary(computer, identity)
      if (!mountedRef.current) return
      setTracks(list)
      try {
        const storage = await import('../../storage')
        await storage.setItemAsync(cacheKey, JSON.stringify(list))
      } catch { /* ignore */ }
    } catch (err) {
      if (!mountedRef.current) return
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (mountedRef.current) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [computer, identity, cacheKey])

  useEffect(() => {
    void loadLibrary(false)
  }, [loadLibrary])

  useEffect(() => {
    if (refreshSeq !== prevRefreshRef.current) {
      prevRefreshRef.current = refreshSeq
      void loadLibrary(true)
    }
  }, [refreshSeq, loadLibrary])

  const filteredTracks = useMemo(() => {
    const q = filterText.trim().toLowerCase()
    if (!q) return tracks
    return tracks.filter(t =>
      (t.title || '').toLowerCase().includes(q)
      || (t.artist || '').toLowerCase().includes(q)
      || (t.name || '').toLowerCase().includes(q),
    )
  }, [tracks, filterText])

  const handleEnrich = async () => {
    setEnriching(true)
    try {
      await mobileProxyJson(computer, identity, '/music-api/enrich', { method: 'POST', timeoutMs: 90_000 })
      await loadLibrary(false)
      Alert.alert('已完成', '已尝试补全缺失的歌词与封面。')
    } catch (err) {
      Alert.alert('补全失败', err instanceof Error ? err.message : String(err))
    } finally {
      if (mountedRef.current) setEnriching(false)
    }
  }

  const handleSearch = async () => {
    const q = searchQuery.trim()
    if (!q) return
    setSearching(true)
    setSearchError(null)
    try {
      const res = await mobileProxyJson<{ ok: boolean; songs?: SearchSong[]; error?: string }>(
        computer,
        identity,
        `/music-api/search?q=${encodeURIComponent(q)}`,
        { timeoutMs: 30_000 },
      )
      if (!mountedRef.current) return
      setSearchResults(Array.isArray(res?.songs) ? res.songs : [])
    } catch (err) {
      if (!mountedRef.current) return
      setSearchError(err instanceof Error ? err.message : String(err))
    } finally {
      if (mountedRef.current) setSearching(false)
    }
  }

  const handleDownload = async (song: SearchSong) => {
    const key = `${song.source}:${song.id}`
    setDownloadingKey(key)
    try {
      const params = new URLSearchParams({
        id: song.id,
        source: song.source,
        name: song.name,
        artist: song.artist ?? '',
        album: song.album ?? '',
        cover: song.cover ?? '',
        extra: song.extra ?? '',
      })
      const res = await mobileProxyJson<{ ok?: boolean; filename?: string; error?: string }>(
        computer,
        identity,
        `/music-api/download?${params.toString()}`,
        { method: 'POST', timeoutMs: 90_000 },
      )
      if (res?.ok === false) throw new Error(res.error || '下载失败')
      const updated = await fetchMusicLibrary(computer, identity)
      if (!mountedRef.current) return
      setTracks(updated)
      Alert.alert('已保存到云盘', `《${song.name}》已下载到 音乐/ 目录`, [
        { text: '好的', style: 'cancel' },
        {
          text: '立即播放',
          onPress: () => {
            const match = updated.find(t => (res?.filename && t.name === res.filename) || t.title === song.name)
            if (match) {
              setTab('library')
              void playTrack(match, { computer, identity, tracks: updated })
            }
          },
        },
      ])
    } catch (err) {
      Alert.alert('下载失败', err instanceof Error ? err.message : String(err))
    } finally {
      if (mountedRef.current) setDownloadingKey(null)
    }
  }

  const activeLine = useMemo(
    () => activeLyricIndex(music.lyrics, music.currentTime),
    [music.lyrics, music.currentTime],
  )

  useEffect(() => {
    if (!playerOpen || !showLyrics || activeLine < 0) return
    lyricScrollRef.current?.scrollTo({ y: Math.max(0, activeLine * 44 - 130), animated: true })
  }, [playerOpen, showLyrics, activeLine])

  const canvas = dark ? p.main : p.sidebar
  const curTrack = music.currentTrack
  const curCover = curTrack ? coverSourceFor(computer, music.mediaToken, curTrack.coverFile) : null
  const progressRatio = music.duration > 0 ? Math.min(1, Math.max(0, music.currentTime / music.duration)) : 0

  return (
    <View style={{ flex: 1, backgroundColor: canvas }}>
      {/* Segmented header */}
      <View style={[styles.topBar, { borderBottomColor: p.line }]}>
        <View style={[styles.segment, { backgroundColor: dark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)' }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setTab('library')}
            style={[styles.segBtn, tab === 'library' && { backgroundColor: p.card }]}
          >
            <Text style={{ fontSize: 13, fontWeight: tab === 'library' ? '600' : '500', color: tab === 'library' ? p.ink : p.ink2 }}>
              曲库 ({tracks.length})
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setTab('search')}
            style={[styles.segBtn, tab === 'search' && { backgroundColor: p.card }]}
          >
            <Text style={{ fontSize: 13, fontWeight: tab === 'search' ? '600' : '500', color: tab === 'search' ? p.ink : p.ink2 }}>
              搜歌下载
            </Text>
          </Pressable>
        </View>
        {tab === 'library' ? (
          <Pressable
            accessibilityRole="button"
            disabled={enriching}
            onPress={() => void handleEnrich()}
            style={({ pressed }) => [styles.enrichBtn, { backgroundColor: `${ACCENT}18`, opacity: enriching || pressed ? 0.6 : 1 }]}
          >
            <Text style={{ fontSize: 12, fontWeight: '600', color: ACCENT }}>
              {enriching ? '补全中…' : '补歌词封面'}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {tab === 'library' ? (
        <View style={{ flex: 1 }}>
          {/* Library filter bar */}
          <View style={[styles.searchBox, { backgroundColor: p.card, borderColor: p.line }]}>
            <SearchIcon size={15} color={p.ink3} />
            <TextInput
              value={filterText}
              onChangeText={setFilterText}
              placeholder="筛选本地曲库（歌名 / 歌手）"
              placeholderTextColor={p.ink3}
              style={{ flex: 1, fontSize: 14, color: p.ink, paddingVertical: 4 }}
              autoCapitalize="none"
              autoCorrect={false}
              clearButtonMode="while-editing"
            />
          </View>

          {error !== null ? (
            <View style={[styles.errorBanner, { backgroundColor: p.card, borderColor: p.danger }]}>
              <Text style={[typeScale.small, { color: p.danger, flex: 1 }]}>{error}</Text>
              <Pressable onPress={() => void loadLibrary(true)}>
                <Text style={[typeScale.small, { color: ACCENT, fontWeight: '600' }]}>重试</Text>
              </Pressable>
            </View>
          ) : null}

          {loading && tracks.length === 0 ? (
            <View style={styles.center}>
              <ActivityIndicator color={ACCENT} />
              <Text style={[typeScale.small, { color: p.ink3, marginTop: 10 }]}>正在读取云盘音乐…</Text>
            </View>
          ) : (
            <FlatList
              data={filteredTracks}
              keyExtractor={(item) => item.path}
              contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: curTrack ? 96 : 28, paddingTop: 4 }}
              refreshControl={
                <RefreshControl refreshing={refreshing} onRefresh={() => void loadLibrary(true)} tintColor={ACCENT} colors={[ACCENT]} />
              }
              ListEmptyComponent={
                <View style={styles.center}>
                  <Text style={[typeScale.small, { color: p.ink3 }]}>
                    {filterText.trim() ? '没有匹配的歌曲' : '云盘 音乐/ 目录暂无歌曲，点上方「搜歌下载」添加'}
                  </Text>
                </View>
              }
              renderItem={({ item }) => {
                const isCurrent = curTrack?.path === item.path
                const cover = coverSourceFor(computer, music.mediaToken, item.coverFile)
                return (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      if (isCurrent) {
                        togglePlayPause()
                      } else {
                        void playTrack(item, { computer, identity, tracks })
                      }
                    }}
                    style={({ pressed }) => [
                      styles.trackRow,
                      {
                        backgroundColor: isCurrent
                          ? `${ACCENT}16`
                          : pressed
                            ? p.hover
                            : p.card,
                        borderColor: isCurrent ? `${ACCENT}55` : p.line,
                      },
                    ]}
                  >
                    {cover ? (
                      <Image source={cover} style={styles.trackCover} />
                    ) : (
                      <View style={[styles.trackCover, styles.coverFallback, { backgroundColor: `${ACCENT}1f` }]}>
                        <PanelMark kind="music" size={20} color={ACCENT} />
                      </View>
                    )}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        style={[
                          typeScale.rowName,
                          { color: isCurrent ? ACCENT : p.ink, fontWeight: '600' },
                        ]}
                        numberOfLines={1}
                      >
                        {item.title || item.stem || item.name}
                      </Text>
                      <Text style={[typeScale.small, { color: p.ink3, marginTop: 2 }]} numberOfLines={1}>
                        {item.artist || '未知歌手'}
                        {item.lyricFile ? ' · 词' : ''}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 12, color: isCurrent ? ACCENT : p.ink3, fontVariant: ['tabular-nums'] }}>
                      {isCurrent && music.playing ? '播放中' : formatTime(item.duration)}
                    </Text>
                  </Pressable>
                )
              }}
            />
          )}
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          <View style={styles.searchActionRow}>
            <View style={[styles.searchBox, { flex: 1, marginHorizontal: 0, marginBottom: 0, backgroundColor: p.card, borderColor: p.line }]}>
              <SearchIcon size={15} color={p.ink3} />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                onSubmitEditing={() => void handleSearch()}
                placeholder="搜歌名或歌手，下载到家里云盘…"
                placeholderTextColor={p.ink3}
                returnKeyType="search"
                style={{ flex: 1, fontSize: 14, color: p.ink, paddingVertical: 4 }}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>
            <Pressable
              accessibilityRole="button"
              disabled={searching || searchQuery.trim() === ''}
              onPress={() => void handleSearch()}
              style={({ pressed }) => [
                styles.searchSubmitBtn,
                { backgroundColor: ACCENT, opacity: searching || pressed || searchQuery.trim() === '' ? 0.6 : 1 },
              ]}
            >
              {searching ? <ActivityIndicator size="small" color="#fff" /> : <Text style={{ color: '#fff', fontSize: 14, fontWeight: '600' }}>搜索</Text>}
            </Pressable>
          </View>

          {searchError !== null ? (
            <View style={[styles.errorBanner, { backgroundColor: p.card, borderColor: p.danger }]}>
              <Text style={[typeScale.small, { color: p.danger, flex: 1 }]}>{searchError}</Text>
            </View>
          ) : null}

          <FlatList
            data={searchResults}
            keyExtractor={(item, idx) => `${item.source}:${item.id}:${idx}`}
            contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: curTrack ? 96 : 28, paddingTop: 6 }}
            ListEmptyComponent={
              <View style={styles.center}>
                <Text style={[typeScale.small, { color: p.ink3, textAlign: 'center' }]}>
                  {searching ? '正在聚合多平台搜索…' : '输入歌名或歌手，一键抓取音频 + 歌词 + 封面保存到云盘'}
                </Text>
              </View>
            }
            renderItem={({ item }) => {
              const key = `${item.source}:${item.id}`
              const busy = downloadingKey === key
              return (
                <View style={[styles.trackRow, { backgroundColor: p.card, borderColor: p.line }]}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={[typeScale.rowName, { color: p.ink, fontWeight: '600', flexShrink: 1 }]} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <View style={[styles.sourceTag, { backgroundColor: `${ACCENT}18` }]}>
                        <Text style={{ fontSize: 10, fontWeight: '600', color: ACCENT }}>
                          {SOURCE_LABELS[item.source] ?? item.source}
                        </Text>
                      </View>
                    </View>
                    <Text style={[typeScale.small, { color: p.ink3, marginTop: 2 }]} numberOfLines={1}>
                      {[item.artist, item.album].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    disabled={downloadingKey !== null}
                    onPress={() => void handleDownload(item)}
                    style={({ pressed }) => [
                      styles.dlBtn,
                      { backgroundColor: `${ACCENT}1c`, opacity: busy || pressed || downloadingKey !== null ? 0.55 : 1 },
                    ]}
                  >
                    {busy ? (
                      <ActivityIndicator size="small" color={ACCENT} />
                    ) : (
                      <Text style={{ fontSize: 12, fontWeight: '600', color: ACCENT }}>下载</Text>
                    )}
                  </Pressable>
                </View>
              )
            }}
          />
        </View>
      )}

      {/* Sticky Now Playing Dock inside Music screen */}
      {curTrack ? (
        <View style={[styles.dock, { backgroundColor: p.card, borderTopColor: p.line, paddingBottom: Math.max(insets.bottom, 10) }]}>
          <View style={[styles.dockProgressBg, { backgroundColor: p.line }]}>
            <View style={[styles.dockProgressFill, { width: `${Math.round(progressRatio * 100)}%`, backgroundColor: ACCENT }]} />
          </View>
          <Pressable onPress={() => setPlayerOpen(true)} style={styles.dockRow}>
            {curCover ? (
              <Image source={curCover} style={styles.dockCover} />
            ) : (
              <View style={[styles.dockCover, styles.coverFallback, { backgroundColor: `${ACCENT}1f` }]}>
                <PanelMark kind="music" size={20} color={ACCENT} />
              </View>
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[typeScale.small, { color: p.ink, fontWeight: '600' }]} numberOfLines={1}>
                {curTrack.title || curTrack.stem || curTrack.name}
              </Text>
              <Text style={{ fontSize: 11, color: p.ink3, marginTop: 1 }} numberOfLines={1}>
                {music.error ? music.error : (curTrack.artist || '点击展开歌词与进度')}
              </Text>
            </View>
            <Pressable onPress={(e) => { e.stopPropagation(); togglePlayPause() }} hitSlop={8} style={styles.dockCtrl}>
              {music.buffering ? (
                <ActivityIndicator size="small" color={p.ink} />
              ) : music.playing ? (
                <PauseIcon color={p.ink} size={22} />
              ) : (
                <PlayIcon color={p.ink} size={22} />
              )}
            </Pressable>
            <Pressable onPress={(e) => { e.stopPropagation(); void nextTrack() }} hitSlop={8} style={styles.dockCtrl}>
              <NextIcon color={p.ink2} size={20} />
            </Pressable>
          </Pressable>
        </View>
      ) : null}

      {/* Full-Screen Now Playing + Synced Lyrics Modal */}
      <Modal visible={playerOpen && curTrack !== null} animationType="slide" onRequestClose={() => setPlayerOpen(false)}>
        <View style={{ flex: 1, backgroundColor: p.main, paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 20), paddingHorizontal: 22 }}>
          <View style={styles.modalHeader}>
            <Pressable onPress={() => setPlayerOpen(false)} hitSlop={10} style={{ paddingVertical: 6, paddingHorizontal: 4 }}>
              <Text style={{ fontSize: 15, color: p.ink2 }}>收起</Text>
            </Pressable>
            <View style={[styles.segment, { width: 148, backgroundColor: dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)' }]}>
              <Pressable onPress={() => setShowLyrics(false)} style={[styles.segBtn, !showLyrics && { backgroundColor: p.card }]}>
                <Text style={{ fontSize: 12, fontWeight: '600', color: !showLyrics ? p.ink : p.ink2 }}>封面</Text>
              </Pressable>
              <Pressable onPress={() => setShowLyrics(true)} style={[styles.segBtn, showLyrics && { backgroundColor: p.card }]}>
                <Text style={{ fontSize: 12, fontWeight: '600', color: showLyrics ? p.ink : p.ink2 }}>歌词</Text>
              </Pressable>
            </View>
            <Pressable onPress={() => { cyclePlayMode() }} hitSlop={10} style={{ paddingVertical: 6, paddingHorizontal: 4 }}>
              <Text style={{ fontSize: 12, fontWeight: '600', color: ACCENT }}>{MODE_LABELS[music.playMode]}</Text>
            </Pressable>
          </View>

          {!showLyrics ? (
            <Pressable onPress={() => setShowLyrics(true)} style={styles.artworkStage}>
              {curCover ? (
                <Image source={curCover} style={styles.bigCover} />
              ) : (
                <View style={[styles.bigCover, styles.coverFallback, { backgroundColor: `${ACCENT}1f` }]}>
                  <PanelMark kind="music" size={72} color={ACCENT} />
                </View>
              )}
              {music.lyrics.length > 0 && activeLine >= 0 ? (
                <Text style={{ fontSize: 14, color: p.ink2, marginTop: 20, textAlign: 'center' }} numberOfLines={2}>
                  {music.lyrics[activeLine]?.text}
                </Text>
              ) : null}
            </Pressable>
          ) : (
            <ScrollView
              ref={lyricScrollRef}
              style={{ flex: 1, marginVertical: 14 }}
              contentContainerStyle={{ paddingVertical: 60, gap: 16 }}
              showsVerticalScrollIndicator={false}
            >
              {music.lyricsLoading ? (
                <ActivityIndicator color={ACCENT} />
              ) : music.lyrics.length === 0 ? (
                <Text style={{ textAlign: 'center', color: p.ink3, fontSize: 15, marginTop: 60 }}>
                  暂无同步歌词（可在曲库顶部点「补歌词封面」）
                </Text>
              ) : (
                music.lyrics.map((line, idx) => {
                  const isActive = idx === activeLine
                  return (
                    <Pressable key={`${line.time}-${idx}`} onPress={() => void seekToSeconds(line.time)}>
                      <Text
                        style={{
                          textAlign: 'center',
                          fontSize: isActive ? 19 : 15,
                          fontWeight: isActive ? '700' : '400',
                          color: isActive ? ACCENT : p.ink3,
                          lineHeight: 28,
                        }}
                      >
                        {line.text}
                      </Text>
                    </Pressable>
                  )
                })
              )}
            </ScrollView>
          )}

          {/* Track info */}
          <View style={{ marginBottom: 14 }}>
            <Text style={{ fontSize: 21, fontWeight: '700', color: p.ink }} numberOfLines={1}>
              {curTrack?.title || curTrack?.stem || curTrack?.name}
            </Text>
            <Text style={{ fontSize: 14, color: p.ink2, marginTop: 4 }} numberOfLines={1}>
              {curTrack?.artist || '未知歌手'}
            </Text>
          </View>

          {/* Interactive Seek Bar */}
          <View style={{ marginBottom: 18 }}>
            <Pressable
              onLayout={(e) => {
                const w = e.nativeEvent.layout.width
                if (w > 0) setBarWidth(w)
              }}
              onPress={(e) => {
                if (music.duration <= 0) return
                const ratio = Math.min(1, Math.max(0, e.nativeEvent.locationX / barWidth))
                void seekToSeconds(ratio * music.duration)
              }}
              style={styles.seekHit}
            >
              <View style={[styles.seekTrack, { backgroundColor: p.line }]}>
                <View style={[styles.seekFill, { width: `${Math.round(progressRatio * 100)}%`, backgroundColor: ACCENT }]} />
              </View>
            </Pressable>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
              <Text style={{ fontSize: 11, color: p.ink3, fontVariant: ['tabular-nums'] }}>{formatTime(music.currentTime)}</Text>
              <Text style={{ fontSize: 11, color: p.ink3, fontVariant: ['tabular-nums'] }}>{formatTime(music.duration)}</Text>
            </View>
          </View>

          {/* Transport Controls */}
          <View style={styles.controlsRow}>
            <Pressable onPress={() => void prevTrack()} hitSlop={12} style={styles.transportBtn}>
              <PrevIcon color={p.ink} size={30} />
            </Pressable>
            <Pressable
              onPress={() => togglePlayPause()}
              style={[styles.playBigBtn, { backgroundColor: ACCENT }]}
            >
              {music.buffering ? (
                <ActivityIndicator color="#fff" />
              ) : music.playing ? (
                <PauseIcon color="#fff" size={30} />
              ) : (
                <PlayIcon color="#fff" size={30} />
              )}
            </Pressable>
            <Pressable onPress={() => void nextTrack()} hitSlop={12} style={styles.transportBtn}>
              <NextIcon color={p.ink} size={30} />
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  segment: { flex: 1, flexDirection: 'row', borderRadius: 10, padding: 3 },
  segBtn: { flex: 1, paddingVertical: 6, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  enrichBtn: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 9 },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 14, marginTop: 10, marginBottom: 8, paddingHorizontal: 12, height: 38, borderRadius: 11, borderWidth: StyleSheet.hairlineWidth },
  searchActionRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 6 },
  searchSubmitBtn: { height: 38, paddingHorizontal: 16, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  errorBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 14, marginBottom: 8, padding: 11, borderRadius: 11, borderWidth: StyleSheet.hairlineWidth },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  trackRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, marginBottom: 8 },
  trackCover: { width: 46, height: 46, borderRadius: 10 },
  coverFallback: { alignItems: 'center', justifyContent: 'center' },
  sourceTag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5 },
  dlBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 9, minWidth: 52, alignItems: 'center' },
  dock: { borderTopWidth: StyleSheet.hairlineWidth },
  dockProgressBg: { height: 2, width: '100%' },
  dockProgressFill: { height: 2 },
  dockRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingTop: 10 },
  dockCover: { width: 42, height: 42, borderRadius: 9 },
  dockCtrl: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  artworkStage: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 16 },
  bigCover: { width: 268, height: 268, borderRadius: 22 },
  seekHit: { paddingVertical: 12 },
  seekTrack: { height: 5, borderRadius: 3, overflow: 'hidden' },
  seekFill: { height: 5, borderRadius: 3 },
  controlsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 36, marginBottom: 10 },
  transportBtn: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  playBigBtn: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center' },
})
