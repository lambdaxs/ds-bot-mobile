import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  BackHandler,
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
import * as Clipboard from 'expo-clipboard'
import * as DocumentPicker from 'expo-document-picker'
import { Directory, File, Paths } from 'expo-file-system'
import * as ImagePicker from 'expo-image-picker'
import * as Sharing from 'expo-sharing'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { gatewayBaseUrl } from '../../nav/panels.ts'
import { getMediaToken, mobileMediaSource, mobileProxyFetch, mobileProxyJson } from '../api.ts'
import type { NativePluginProps } from '../registry.ts'
import { playTrack } from '../music/music-store.ts'
import { type as typeScale, useTheme } from '../../ui/tokens.ts'
import { DotsIcon, PlusIcon, SearchIcon } from '../../ui/icons.tsx'

interface DriveEntry {
  name: string
  path: string
  isDir: boolean
  size: number
  mtime: number
}

interface DriveCrumb {
  name: string
  path: string
}

interface DriveListResponse {
  path: string
  crumbs: DriveCrumb[]
  entries: DriveEntry[]
}

const ACCENT = '#0ea5e9'
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.heic', '.avif'])
const AUDIO_EXTS = new Set(['.mp3', '.flac', '.m4a', '.wav', '.ogg', '.aac', '.opus'])
const VIDEO_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi'])
const TEXT_EXTS = new Set([
  '.txt', '.md', '.markdown', '.json', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx',
  '.py', '.sh', '.yml', '.yaml', '.toml', '.ini', '.conf', '.log', '.csv', '.xml',
  '.html', '.css', '.sql', '.go', '.rs', '.java', '.c', '.h', '.cpp', '.lrc',
])

function extOf(name: string): string {
  const idx = name.lastIndexOf('.')
  return idx > 0 ? name.slice(idx).toLowerCase() : ''
}

function fileCategory(entry: DriveEntry): { label: string; color: string; kind: 'dir' | 'image' | 'audio' | 'video' | 'text' | 'file' } {
  if (entry.isDir) return { label: '目录', color: '#f59e0b', kind: 'dir' }
  const ext = extOf(entry.name)
  if (IMAGE_EXTS.has(ext)) return { label: '图片', color: '#10b981', kind: 'image' }
  if (AUDIO_EXTS.has(ext)) return { label: '音频', color: '#ec4899', kind: 'audio' }
  if (VIDEO_EXTS.has(ext)) return { label: '视频', color: '#8b5cf6', kind: 'video' }
  if (TEXT_EXTS.has(ext)) return { label: '文本', color: '#3b82f6', kind: 'text' }
  return { label: ext ? ext.slice(1).toUpperCase().slice(0, 4) : '文件', color: '#64748b', kind: 'file' }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let n = bytes
  let u = 0
  while (n >= 1024 && u < units.length - 1) { n /= 1024; u += 1 }
  return `${u === 0 ? n : n.toFixed(1)} ${units[u]}`
}

function formatDate(ms: number): string {
  if (!ms) return ''
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function CloudDrivePlugin({ computer, identity, refreshSeq }: NativePluginProps) {
  const { p, dark } = useTheme()
  const insets = useSafeAreaInsets()

  const [dirPath, setDirPath] = useState('')
  const [crumbs, setCrumbs] = useState<DriveCrumb[]>([{ name: '我的云盘', path: '' }])
  const [entries, setEntries] = useState<DriveEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [mediaToken, setMediaToken] = useState<string | null>(null)

  // Search state
  const [searchText, setSearchText] = useState('')
  const [searchMode, setSearchMode] = useState(false)
  const [searching, setSearching] = useState(false)

  // Modals & busy indicators
  const [actionEntry, setActionEntry] = useState<DriveEntry | null>(null)
  const [addSheetOpen, setAddSheetOpen] = useState(false)
  const [promptMode, setPromptMode] = useState<{ kind: 'mkdir' | 'rename'; target?: DriveEntry } | null>(null)
  const [promptValue, setPromptValue] = useState('')
  const [busyLabel, setBusyLabel] = useState<string | null>(null)

  // Preview modals
  const [imagePreview, setImagePreview] = useState<DriveEntry | null>(null)
  const [textPreview, setTextPreview] = useState<{ entry: DriveEntry; text: string; truncated: boolean } | null>(null)

  const mountedRef = useRef(true)
  const prevRefreshRef = useRef(refreshSeq)

  useEffect(() => {
    mountedRef.current = true
    void getMediaToken(computer, identity).then(tok => {
      if (mountedRef.current) setMediaToken(tok)
    }).catch(() => {})
    return () => { mountedRef.current = false }
  }, [computer, identity])

  const loadDir = useCallback(async (targetPath: string, manual = false) => {
    setError(null)
    if (manual) setRefreshing(true)
    else setLoading(true)
    try {
      const tok = await getMediaToken(computer, identity)
      const q = targetPath ? `?path=${encodeURIComponent(targetPath)}` : ''
      const res = await mobileProxyJson<DriveListResponse>(computer, identity, `/cloud-drive/api/list${q}`)
      if (!mountedRef.current) return
      setMediaToken(tok)
      setDirPath(res.path ?? targetPath)
      setCrumbs(Array.isArray(res.crumbs) && res.crumbs.length > 0 ? res.crumbs : [{ name: '我的云盘', path: '' }])
      const list = Array.isArray(res.entries) ? res.entries : []
      list.sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name, 'zh-CN'))
      setEntries(list)
      setSearchMode(false)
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
    void loadDir('', false)
  }, [loadDir])

  useEffect(() => {
    if (refreshSeq !== prevRefreshRef.current) {
      prevRefreshRef.current = refreshSeq
      void loadDir(dirPath, true)
    }
  }, [refreshSeq, loadDir, dirPath])

  // Android hardware back pops up one folder level before exiting Cloud Drive.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (imagePreview) { setImagePreview(null); return true }
      if (textPreview) { setTextPreview(null); return true }
      if (searchMode) {
        setSearchText('')
        void loadDir(dirPath, false)
        return true
      }
      if (dirPath !== '') {
        const parent = crumbs.length >= 2 ? crumbs[crumbs.length - 2].path : ''
        void loadDir(parent, false)
        return true
      }
      return false
    })
    return () => sub.remove()
  }, [dirPath, crumbs, imagePreview, textPreview, searchMode, loadDir])

  const handleSearch = async () => {
    const q = searchText.trim()
    if (!q) {
      if (searchMode) void loadDir(dirPath, false)
      return
    }
    setSearching(true)
    setError(null)
    try {
      const res = await mobileProxyJson<{ entries?: DriveEntry[] }>(
        computer,
        identity,
        `/cloud-drive/api/search?q=${encodeURIComponent(q)}`,
      )
      if (!mountedRef.current) return
      setEntries(Array.isArray(res?.entries) ? res.entries : [])
      setSearchMode(true)
    } catch (err) {
      if (!mountedRef.current) return
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (mountedRef.current) setSearching(false)
    }
  }

  const downloadAndShare = async (entry: DriveEntry) => {
    setActionEntry(null)
    setBusyLabel(`正在下载 ${entry.name}…`)
    try {
      const tok = await getMediaToken(computer, identity)
      const source = mobileMediaSource(computer, tok, `/cloud-drive/api/file?path=${encodeURIComponent(entry.path)}&download=1`)
      const dir = new Directory(Paths.cache, 'cloud-drive', String(Date.now()))
      dir.create({ intermediates: true })
      const safeName = entry.name.replace(/[\\/\u0000-\u001f]/g, '_') || 'file'
      const dest = new File(dir, safeName)
      const saved = await File.downloadFileAsync(source.uri, dest, { headers: source.headers, idempotent: true })
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(saved.uri, { dialogTitle: entry.name })
      } else {
        Alert.alert('下载完成', `已保存到：${saved.uri}`)
      }
    } catch (err) {
      Alert.alert('下载失败', err instanceof Error ? err.message : String(err))
    } finally {
      if (mountedRef.current) setBusyLabel(null)
    }
  }

  const openEntry = async (entry: DriveEntry) => {
    if (entry.isDir) {
      void loadDir(entry.path, false)
      return
    }
    const cat = fileCategory(entry)
    if (cat.kind === 'image') {
      const tok = mediaToken ?? await getMediaToken(computer, identity).catch(() => null)
      if (tok && mountedRef.current) setMediaToken(tok)
      setImagePreview(entry)
      return
    }
    if (cat.kind === 'text') {
      setBusyLabel(`正在打开 ${entry.name}…`)
      try {
        const res = await mobileProxyJson<{ text: string; truncated: boolean }>(
          computer,
          identity,
          `/cloud-drive/api/text?path=${encodeURIComponent(entry.path)}&limit=200000`,
        )
        if (!mountedRef.current) return
        setTextPreview({ entry, text: res.text ?? '', truncated: Boolean(res.truncated) })
      } catch (err) {
        Alert.alert('读取失败', err instanceof Error ? err.message : String(err))
      } finally {
        if (mountedRef.current) setBusyLabel(null)
      }
      return
    }
    if (cat.kind === 'audio') {
      const stem = entry.name.replace(/\.[^.]+$/, '')
      void playTrack({
        name: entry.name,
        path: entry.path,
        stem,
        title: stem,
        artist: dirPath || '云盘音频',
        size: entry.size,
      }, { computer, identity })
      Alert.alert('开始播放', `正在原生后台播放《${entry.name}》`)
      return
    }
    void downloadAndShare(entry)
  }

  const uploadLocalUri = async (uri: string, fileName: string, mimeType?: string) => {
    const cleanName = fileName.replace(/[\\/\u0000-\u001f]/g, '_') || `upload-${Date.now()}`
    setBusyLabel(`正在上传 ${cleanName}…`)
    try {
      const localRes = await fetch(uri)
      const blob = await localRes.blob()
      const q = new URLSearchParams({ path: dirPath, name: cleanName })
      const upRes = await mobileProxyFetch(
        computer,
        identity,
        `/cloud-drive/api/upload?${q.toString()}`,
        {
          method: 'POST',
          headers: { 'Content-Type': mimeType || 'application/octet-stream' },
          body: blob,
          timeoutMs: 120_000,
        },
      )
      if (!upRes.ok) {
        const txt = await upRes.text().catch(() => '')
        throw new Error(txt || `HTTP ${upRes.status}`)
      }
      await loadDir(dirPath, false)
    } catch (err) {
      Alert.alert('上传失败', err instanceof Error ? err.message : String(err))
    } finally {
      if (mountedRef.current) setBusyLabel(null)
    }
  }

  const pickAndUploadPhoto = async () => {
    setAddSheetOpen(false)
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: false,
        quality: 1,
      })
      if (res.canceled || !res.assets?.[0]) return
      const asset = res.assets[0]
      const name = asset.fileName || `media-${Date.now()}${asset.type === 'video' ? '.mp4' : '.jpg'}`
      await uploadLocalUri(asset.uri, name, asset.mimeType ?? undefined)
    } catch (err) {
      Alert.alert('选择媒体失败', err instanceof Error ? err.message : String(err))
    }
  }

  const pickAndUploadFile = async () => {
    setAddSheetOpen(false)
    try {
      const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false })
      if (res.canceled || !res.assets?.[0]) return
      const asset = res.assets[0]
      await uploadLocalUri(asset.uri, asset.name || `file-${Date.now()}`, asset.mimeType ?? undefined)
    } catch (err) {
      Alert.alert('选择文件失败', err instanceof Error ? err.message : String(err))
    }
  }

  const submitPrompt = async () => {
    const mode = promptMode
    const name = promptValue.trim()
    if (!mode || !name) return
    setPromptMode(null)
    setBusyLabel(mode.kind === 'mkdir' ? '正在创建文件夹…' : '正在重命名…')
    try {
      if (mode.kind === 'mkdir') {
        await mobileProxyJson(computer, identity, '/cloud-drive/api/mkdir', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: dirPath, name }),
        })
      } else if (mode.target) {
        await mobileProxyJson(computer, identity, '/cloud-drive/api/rename', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: mode.target.path, name }),
        })
      }
      await loadDir(dirPath, false)
    } catch (err) {
      Alert.alert('操作失败', err instanceof Error ? err.message : String(err))
    } finally {
      if (mountedRef.current) setBusyLabel(null)
    }
  }

  const sharePublicLink = async (entry: DriveEntry) => {
    setActionEntry(null)
    setBusyLabel('正在生成分享链接…')
    try {
      const res = await mobileProxyJson<{ token: string; url: string }>(
        computer,
        identity,
        '/cloud-drive/api/share',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: entry.path, hours: 24 * 7 }),
        },
      )
      const base = gatewayBaseUrl(computer.server) ?? ''
      const fullUrl = `${base}/cloud-drive${res.url}`
      await Clipboard.setStringAsync(fullUrl)
      Alert.alert('分享链接已复制（7天有效）', fullUrl)
    } catch (err) {
      Alert.alert('生成分享失败', err instanceof Error ? err.message : String(err))
    } finally {
      if (mountedRef.current) setBusyLabel(null)
    }
  }

  const confirmDelete = (entry: DriveEntry) => {
    setActionEntry(null)
    Alert.alert(
      '确认删除',
      `确定永久删除${entry.isDir ? '文件夹' : '文件'}「${entry.name}」吗？`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusyLabel('正在删除…')
              try {
                await mobileProxyJson(computer, identity, '/cloud-drive/api/delete', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ path: entry.path }),
                })
                await loadDir(dirPath, false)
              } catch (err) {
                Alert.alert('删除失败', err instanceof Error ? err.message : String(err))
              } finally {
                if (mountedRef.current) setBusyLabel(null)
              }
            })()
          },
        },
      ],
    )
  }

  const canvas = dark ? p.main : p.sidebar

  return (
    <View style={{ flex: 1, backgroundColor: canvas }}>
      {/* Search + Add bar */}
      <View style={styles.topRow}>
        <View style={[styles.searchBox, { backgroundColor: p.card, borderColor: p.line }]}>
          <SearchIcon size={15} color={p.ink3} />
          <TextInput
            value={searchText}
            onChangeText={setSearchText}
            onSubmitEditing={() => void handleSearch()}
            placeholder="搜索云盘文件名…"
            placeholderTextColor={p.ink3}
            returnKeyType="search"
            style={{ flex: 1, fontSize: 14, color: p.ink, paddingVertical: 4 }}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {searchMode ? (
            <Pressable onPress={() => { setSearchText(''); void loadDir(dirPath, false) }} hitSlop={6}>
              <Text style={{ fontSize: 12, color: ACCENT, fontWeight: '600' }}>取消</Text>
            </Pressable>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="上传或新建"
          onPress={() => setAddSheetOpen(true)}
          style={({ pressed }) => [styles.addBtn, { backgroundColor: ACCENT, opacity: pressed ? 0.85 : 1 }]}
        >
          <PlusIcon size={18} color="#fff" />
        </Pressable>
      </View>

      {/* Breadcrumbs */}
      {!searchMode ? (
        <View style={styles.crumbsWrap}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.crumbsRow}
            style={{ flexGrow: 0, flexShrink: 0 }}
          >
            {crumbs.map((c, idx) => {
              const isLast = idx === crumbs.length - 1
              return (
                <View key={c.path || 'root'} style={{ flexDirection: 'row', alignItems: 'center' }}>
                  {idx > 0 ? <Text style={{ color: p.ink3, marginHorizontal: 4 }}>/</Text> : null}
                  <Pressable
                    onPress={() => { if (!isLast) void loadDir(c.path, false) }}
                    style={[
                      styles.crumbChip,
                      { backgroundColor: isLast ? `${ACCENT}1c` : p.card, borderColor: isLast ? `${ACCENT}55` : p.line },
                    ]}
                  >
                    <Text style={{ fontSize: 12, lineHeight: 16, includeFontPadding: false, fontWeight: isLast ? '600' : '500', color: isLast ? ACCENT : p.ink2 }}>
                      {c.name}
                    </Text>
                  </Pressable>
                </View>
              )
            })}
          </ScrollView>
        </View>
      ) : (
        <View style={{ paddingHorizontal: 16, paddingBottom: 6 }}>
          <Text style={[typeScale.small, { color: p.ink3 }]}>
            搜索「{searchText}」找到 {entries.length} 项
          </Text>
        </View>
      )}

      {error !== null ? (
        <View style={[styles.errorBanner, { backgroundColor: p.card, borderColor: p.danger }]}>
          <Text style={[typeScale.small, { color: p.danger, flex: 1 }]}>{error}</Text>
          <Pressable onPress={() => void loadDir(dirPath, true)}>
            <Text style={[typeScale.small, { color: ACCENT, fontWeight: '600' }]}>重试</Text>
          </Pressable>
        </View>
      ) : null}

      {(loading || searching) && entries.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator color={ACCENT} />
          <Text style={[typeScale.small, { color: p.ink3, marginTop: 10 }]}>
            {searching ? '正在搜索…' : '正在加载目录…'}
          </Text>
        </View>
      ) : (
        <FlatList
          data={entries}
          keyExtractor={(item) => item.path}
          contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 32, paddingTop: 2 }}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void loadDir(dirPath, true)} tintColor={ACCENT} colors={[ACCENT]} />
          }
          ListEmptyComponent={
            <View style={styles.center}>
              <Text style={[typeScale.small, { color: p.ink3 }]}>
                {searchMode ? '没有找到匹配的文件' : '当前目录为空，点右上角 + 上传文件'}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const cat = fileCategory(item)
            return (
              <Pressable
                accessibilityRole="button"
                onPress={() => void openEntry(item)}
                onLongPress={() => setActionEntry(item)}
                style={({ pressed }) => [
                  styles.entryRow,
                  { backgroundColor: pressed ? p.hover : p.card, borderColor: p.line },
                ]}
              >
                <View style={[styles.typeBadge, { backgroundColor: `${cat.color}1c` }]}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: cat.color }}>{cat.label}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[typeScale.rowName, { color: p.ink, fontWeight: '500' }]} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text style={{ fontSize: 11, color: p.ink3, marginTop: 2 }} numberOfLines={1}>
                    {searchMode && item.path !== item.name ? `${item.path} · ` : ''}
                    {item.isDir ? '文件夹' : formatBytes(item.size)}
                    {item.mtime ? ` · ${formatDate(item.mtime)}` : ''}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="更多操作"
                  onPress={(e) => { e.stopPropagation(); setActionEntry(item) }}
                  hitSlop={8}
                  style={styles.moreBtn}
                >
                  <DotsIcon size={18} color={p.ink3} />
                </Pressable>
              </Pressable>
            )
          }}
        />
      )}

      {/* Busy overlay */}
      {busyLabel !== null ? (
        <View style={styles.busyOverlay}>
          <View style={[styles.busyCard, { backgroundColor: p.card, borderColor: p.line }]}>
            <ActivityIndicator color={ACCENT} />
            <Text style={[typeScale.small, { color: p.ink, marginTop: 10 }]}>{busyLabel}</Text>
          </View>
        </View>
      ) : null}

      {/* Upload / New Folder Sheet */}
      <Modal visible={addSheetOpen} transparent animationType="fade" onRequestClose={() => setAddSheetOpen(false)}>
        <Pressable style={styles.scrim} onPress={() => setAddSheetOpen(false)}>
          <View style={[styles.sheet, { backgroundColor: p.card, borderColor: p.line, marginBottom: insets.bottom + 8 }]}>
            <Pressable onPress={() => void pickAndUploadPhoto()} style={({ pressed }) => [styles.sheetRow, pressed && { backgroundColor: p.hover }]}>
              <Text style={[typeScale.settingsRow, { color: p.ink }]}>上传手机照片 / 视频</Text>
            </Pressable>
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
            <Pressable onPress={() => void pickAndUploadFile()} style={({ pressed }) => [styles.sheetRow, pressed && { backgroundColor: p.hover }]}>
              <Text style={[typeScale.settingsRow, { color: p.ink }]}>上传本地文件</Text>
            </Pressable>
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
            <Pressable
              onPress={() => {
                setAddSheetOpen(false)
                setPromptValue('')
                setPromptMode({ kind: 'mkdir' })
              }}
              style={({ pressed }) => [styles.sheetRow, pressed && { backgroundColor: p.hover }]}
            >
              <Text style={[typeScale.settingsRow, { color: p.ink }]}>新建文件夹</Text>
            </Pressable>
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
            <Pressable onPress={() => setAddSheetOpen(false)} style={({ pressed }) => [styles.sheetRow, pressed && { backgroundColor: p.hover }]}>
              <Text style={[typeScale.settingsRow, { color: p.ink3 }]}>取消</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      {/* Entry Action Sheet */}
      <Modal visible={actionEntry !== null} transparent animationType="fade" onRequestClose={() => setActionEntry(null)}>
        <Pressable style={styles.scrim} onPress={() => setActionEntry(null)}>
          {actionEntry ? (
            <View style={[styles.sheet, { backgroundColor: p.card, borderColor: p.line, marginBottom: insets.bottom + 8 }]}>
              <View style={{ paddingHorizontal: 18, paddingVertical: 12 }}>
                <Text style={[typeScale.small, { color: p.ink2, fontWeight: '600' }]} numberOfLines={1}>{actionEntry.name}</Text>
              </View>
              <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
              {!actionEntry.isDir ? (
                <>
                  <Pressable onPress={() => void downloadAndShare(actionEntry)} style={({ pressed }) => [styles.sheetRow, pressed && { backgroundColor: p.hover }]}>
                    <Text style={[typeScale.settingsRow, { color: p.ink }]}>下载并分享 / 其他应用打开</Text>
                  </Pressable>
                  <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
                  <Pressable onPress={() => void sharePublicLink(actionEntry)} style={({ pressed }) => [styles.sheetRow, pressed && { backgroundColor: p.hover }]}>
                    <Text style={[typeScale.settingsRow, { color: p.ink }]}>生成 7 天分享链接</Text>
                  </Pressable>
                  <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
                </>
              ) : null}
              <Pressable
                onPress={() => {
                  const target = actionEntry
                  setActionEntry(null)
                  setPromptValue(target.name)
                  setPromptMode({ kind: 'rename', target })
                }}
                style={({ pressed }) => [styles.sheetRow, pressed && { backgroundColor: p.hover }]}
              >
                <Text style={[typeScale.settingsRow, { color: p.ink }]}>重命名</Text>
              </Pressable>
              <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
              <Pressable onPress={() => confirmDelete(actionEntry)} style={({ pressed }) => [styles.sheetRow, pressed && { backgroundColor: p.hover }]}>
                <Text style={[typeScale.settingsRow, { color: p.danger }]}>删除</Text>
              </Pressable>
              <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
              <Pressable onPress={() => setActionEntry(null)} style={({ pressed }) => [styles.sheetRow, pressed && { backgroundColor: p.hover }]}>
                <Text style={[typeScale.settingsRow, { color: p.ink3 }]}>取消</Text>
              </Pressable>
            </View>
          ) : null}
        </Pressable>
      </Modal>

      {/* Mkdir / Rename Dialog */}
      <Modal visible={promptMode !== null} transparent animationType="fade" onRequestClose={() => setPromptMode(null)}>
        <View style={styles.dialogBackdrop}>
          <View style={[styles.dialogCard, { backgroundColor: p.card, borderColor: p.line }]}>
            <Text style={[typeScale.headerTitle, { color: p.ink, marginBottom: 12 }]}>
              {promptMode?.kind === 'mkdir' ? '新建文件夹' : '重命名'}
            </Text>
            <TextInput
              value={promptValue}
              onChangeText={setPromptValue}
              placeholder={promptMode?.kind === 'mkdir' ? '输入文件夹名称' : '输入新名称'}
              placeholderTextColor={p.ink3}
              autoFocus
              onSubmitEditing={() => void submitPrompt()}
              style={[styles.dialogInput, { color: p.ink, borderColor: p.line, backgroundColor: p.main }]}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 14 }}>
              <Pressable onPress={() => setPromptMode(null)} style={{ paddingHorizontal: 14, paddingVertical: 8 }}>
                <Text style={{ fontSize: 14, color: p.ink3 }}>取消</Text>
              </Pressable>
              <Pressable
                onPress={() => void submitPrompt()}
                style={{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 9, backgroundColor: ACCENT }}
              >
                <Text style={{ fontSize: 14, fontWeight: '600', color: '#fff' }}>确定</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Native Full-Screen Image Preview */}
      <Modal visible={imagePreview !== null} animationType="fade" onRequestClose={() => setImagePreview(null)}>
        <View style={{ flex: 1, backgroundColor: '#000', paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 16) }}>
          <View style={styles.previewBar}>
            <Pressable onPress={() => setImagePreview(null)} hitSlop={10}>
              <Text style={{ color: '#fff', fontSize: 15 }}>关闭</Text>
            </Pressable>
            <Text style={{ color: '#fff', fontSize: 14, fontWeight: '600', flex: 1, textAlign: 'center', marginHorizontal: 12 }} numberOfLines={1}>
              {imagePreview?.name}
            </Text>
            {imagePreview ? (
              <Pressable onPress={() => { const target = imagePreview; setImagePreview(null); void downloadAndShare(target) }} hitSlop={10}>
                <Text style={{ color: '#38bdf8', fontSize: 14, fontWeight: '600' }}>保存/分享</Text>
              </Pressable>
            ) : null}
          </View>
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            {imagePreview && mediaToken ? (
              <Image
                source={mobileMediaSource(computer, mediaToken, `/cloud-drive/api/file?path=${encodeURIComponent(imagePreview.path)}`)}
                style={{ width: '100%', height: '100%' }}
                resizeMode="contain"
              />
            ) : (
              <ActivityIndicator color="#fff" />
            )}
          </View>
        </View>
      </Modal>

      {/* Native Text / Code Reader Modal */}
      <Modal visible={textPreview !== null} animationType="slide" onRequestClose={() => setTextPreview(null)}>
        <View style={{ flex: 1, backgroundColor: p.main, paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 12) }}>
          <View style={[styles.previewBar, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: p.line }]}>
            <Pressable onPress={() => setTextPreview(null)} hitSlop={10}>
              <Text style={{ color: p.ink2, fontSize: 15 }}>关闭</Text>
            </Pressable>
            <Text style={{ color: p.ink, fontSize: 15, fontWeight: '600', flex: 1, textAlign: 'center', marginHorizontal: 12 }} numberOfLines={1}>
              {textPreview?.entry.name}
            </Text>
            {textPreview ? (
              <Pressable
                onPress={() => {
                  void Clipboard.setStringAsync(textPreview.text)
                  Alert.alert('已复制', '文本内容已复制到剪贴板')
                }}
                hitSlop={10}
              >
                <Text style={{ color: ACCENT, fontSize: 14, fontWeight: '600' }}>复制</Text>
              </Pressable>
            ) : null}
          </View>
          <ScrollView contentContainerStyle={{ padding: 16 }}>
            {textPreview?.truncated ? (
              <Text style={{ fontSize: 12, color: p.danger, marginBottom: 10 }}>
                文件较大，仅展示前 200 KB；可在列表菜单中下载完整文件。
              </Text>
            ) : null}
            <Text selectable style={{ fontSize: 13.5, lineHeight: 21, color: p.ink, fontFamily: 'monospace' }}>
              {textPreview?.text}
            </Text>
          </ScrollView>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 8 },
  searchBox: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 38, borderRadius: 11, borderWidth: StyleSheet.hairlineWidth },
  addBtn: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  crumbsWrap: { flexShrink: 0, marginBottom: 8 },
  crumbsRow: { paddingHorizontal: 14, alignItems: 'center' },
  crumbChip: {
    minHeight: 28,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 14, marginBottom: 8, padding: 11, borderRadius: 11, borderWidth: StyleSheet.hairlineWidth },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  entryRow: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, marginBottom: 8 },
  typeBadge: { width: 42, height: 42, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  moreBtn: { width: 32, height: 36, alignItems: 'center', justifyContent: 'center' },
  busyOverlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.28)', alignItems: 'center', justifyContent: 'center' },
  busyCard: { paddingHorizontal: 24, paddingVertical: 20, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', minWidth: 160 },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.34)', justifyContent: 'flex-end' },
  sheet: { marginHorizontal: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  sheetRow: { paddingVertical: 15, paddingHorizontal: 18 },
  dialogBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.42)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  dialogCard: { width: '100%', maxWidth: 340, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 18 },
  dialogInput: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, fontSize: 15 },
  previewBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 12 },
})
