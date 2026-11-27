import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { File, Paths } from 'expo-file-system'
import * as ImagePicker from 'expo-image-picker'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path, SvgXml } from 'react-native-svg'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { Markdown } from '../../screens/chat/markdown.tsx'
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  DotsIcon,
  PlusIcon,
  SearchIcon,
} from '../../ui/icons.tsx'
import { MONO, type as typeScale, useTheme } from '../../ui/tokens.ts'
import { mobileRpcCall } from '../api.ts'
import type { NativePluginProps } from '../registry.ts'
import {
  TASK_STATUS_META,
  ancestorFolderPaths,
  buildRecursiveFolderCounts,
  countReadableChars,
  extractMasscodeAssetNames,
  flattenKbTree,
  formatKbDate,
  insertMarkdownAt,
  isKbSplitLayout,
  normalizeTaskStatus,
  pruneExpandedPathsAfterDelete,
  remapExpandedPathsAfterRename,
  rewriteMasscodeImages,
  sortFolders,
  sortNotes,
  validateKbName,
  type KbFolder,
  type KbNoteDetail,
  type KbNoteSummary,
  type KbSearchHit,
  type KbTrashEntry,
  type KbTreeResponse,
  type KbTreeRow,
  type TaskStatus,
} from './kb-model.ts'

const CHANNEL = 'knowledge-base'
const ACCENT = '#3b82f6'
const CACHE_PREFIX = 'dsbot.kb.tree.v1.'

type ViewMode = 'all' | 'tasks' | 'favorites' | 'trash'
type TaskFilter = 'all' | TaskStatus

type ListRow =
  | { kind: 'folder'; folder: KbFolder; totalNotes: number }
  | { kind: 'note'; note: KbNoteSummary; snippet?: string }
  | { kind: 'trash'; entry: KbTrashEntry }

function FolderGlyph({ color, size = 19 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M3 6.5A2.5 2.5 0 0 1 5.5 4h4.17a2 2 0 0 1 1.42.59l1.32 1.32a2 2 0 0 0 1.42.59H18.5A2.5 2.5 0 0 1 21 9v8.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-11Z"
        stroke={color}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
    </Svg>
  )
}

function NoteGlyph({ color, size = 18 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6.5 3.5h7.6L18.5 8v12.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1Z"
        stroke={color}
        strokeWidth={1.7}
        strokeLinejoin="round"
      />
      <Path d="M14 3.5V8h4.5M8.5 12h7M8.5 15.5h5" stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  )
}

function StarGlyph({ filled, color, size = 18 }: { filled: boolean; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? color : 'none'}>
      <Path
        d="M12 3.4l2.62 5.31 5.86.85-4.24 4.13 1 5.84L12 16.77l-5.24 2.76 1-5.84-4.24-4.13 5.86-.85L12 3.4Z"
        stroke={color}
        strokeWidth={1.7}
        strokeLinejoin="round"
      />
    </Svg>
  )
}

function EditGlyph({ color, size = 17 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M16.5 4.5l3 3L8 19H5v-3L16.5 4.5Z"
        stroke={color}
        strokeWidth={1.75}
        strokeLinejoin="round"
      />
    </Svg>
  )
}

function TrashGlyph({ color, size = 17 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4.5 7h15M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M7 7l.8 12.2a1.5 1.5 0 0 0 1.5 1.3h5.4a1.5 1.5 0 0 0 1.5-1.3L17 7"
        stroke={color}
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  )
}

function ChevronDownGlyph({ color, size = 14 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6.5 9.5L12 15l5.5-5.5"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  )
}

function SidebarGlyph({ color, collapsed, size = 19 }: { color: string; collapsed: boolean; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4.5 5.5h15a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17V7a1.5 1.5 0 0 1 1.5-1.5Z"
        stroke={color}
        strokeWidth={1.7}
        strokeLinejoin="round"
      />
      <Path d="M9.5 5.5v13" stroke={color} strokeWidth={1.7} />
      {collapsed ? (
        <Path d="M13 10l2.2 2-2.2 2" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <Path d="M15.2 10L13 12l2.2 2" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
      )}
    </Svg>
  )
}

function TaskBox({ status, onPress }: { status: TaskStatus; onPress?: () => void }) {
  const meta = TASK_STATUS_META[status]
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: status === 'done' }}
      style={[
        styles.taskBox,
        {
          borderColor: meta.color,
          backgroundColor: status === 'done' ? meta.color : status === 'doing' ? meta.bg : 'transparent',
        },
      ]}
    >
      {status === 'done' ? (
        <CheckIcon size={12} color="#fff" />
      ) : status === 'doing' ? (
        <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: meta.color }} />
      ) : null}
    </Pressable>
  )
}

function renderFolderIcon(icon: string | null, svgMap: Record<string, string>, tint: string, size = 19) {
  const raw = (icon ?? '').trim()
  if (raw !== '') {
    if (raw.startsWith('material:')) {
      const xml = svgMap[raw]
      if (xml) {
        const tinted = xml.includes('fill=') ? xml : xml.replace('<svg ', `<svg fill="${tint}" `)
        return <SvgXml xml={tinted} width={size} height={size} color={tint} />
      }
    } else if (!raw.startsWith('lucide:')) {
      return <Text style={{ fontSize: Math.max(13, size - 2) }}>{raw}</Text>
    }
  }
  return <FolderGlyph color={tint} size={size} />
}

export function KnowledgeBasePlugin({ computer, identity, refreshSeq }: NativePluginProps) {
  const { p, dark } = useTheme()
  const insets = useSafeAreaInsets()
  const { width: winWidth, height: winHeight } = useWindowDimensions()
  const isSplit = isKbSplitLayout(winWidth, winHeight)
  const sidebarWidth = Math.min(340, Math.max(272, Math.round(winWidth * 0.3)))
  const accent = ACCENT

  const [folders, setFolders] = useState<KbFolder[]>([])
  const [notes, setNotes] = useState<KbNoteSummary[]>([])
  const [trash, setTrash] = useState<KbTrashEntry[]>([])
  const [iconSvgs, setIconSvgs] = useState<Record<string, string>>({})

  const [mode, setMode] = useState<ViewMode>('all')
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('all')
  const [folderPath, setFolderPath] = useState('')
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set())
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)

  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [trashLoading, setTrashLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [searchHits, setSearchHits] = useState<KbSearchHit[] | null>(null)

  // Opened note state
  const [openNotePath, setOpenNotePath] = useState<string | null>(null)
  const [noteDetail, setNoteDetail] = useState<KbNoteDetail | null>(null)
  const [noteLoading, setNoteLoading] = useState(false)
  const [noteAssets, setNoteAssets] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [draftBody, setDraftBody] = useState('')
  const [selection, setSelection] = useState({ start: 0, end: 0 })
  const [saving, setSaving] = useState(false)
  const [uploadingImage, setUploadingImage] = useState(false)
  const [noteMenuOpen, setNoteMenuOpen] = useState(false)

  // Modals / sheets
  const [addSheetOpen, setAddSheetOpen] = useState(false)
  const [actionItem, setActionItem] = useState<
    | { kind: 'note'; note: KbNoteSummary }
    | { kind: 'folder'; folder: KbFolder }
    | null
  >(null)
  const [promptDialog, setPromptDialog] = useState<{
    title: string
    placeholder: string
    initial: string
    confirmLabel: string
    kind: '笔记' | '文件夹'
    onSubmit: (value: string) => Promise<void>
  } | null>(null)
  const [promptValue, setPromptValue] = useState('')
  const [promptBusy, setPromptBusy] = useState(false)
  const [moveTarget, setMoveTarget] = useState<
    | { kind: 'note'; path: string; name: string; currentFolder: string }
    | { kind: 'folder'; path: string; name: string; currentParent: string }
    | null
  >(null)
  const [busyLabel, setBusyLabel] = useState<string | null>(null)

  const mountedRef = useRef(true)
  const noteLoadSeqRef = useRef(0)
  const assetCacheRef = useRef<Record<string, string>>({})
  const iconSvgsRef = useRef<Record<string, string>>({})
  const foldersRef = useRef<KbFolder[]>([])
  const notesRef = useRef<KbNoteSummary[]>([])

  const toggleFolderExpanded = useCallback((path: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }, [])

  const expandFolderAncestors = useCallback((targetFolderPath: string) => {
    const ancestors = ancestorFolderPaths(targetFolderPath)
    if (ancestors.length === 0) return
    setExpandedFolders(prev => {
      let changed = false
      for (const a of ancestors) {
        if (!prev.has(a)) {
          changed = true
          break
        }
      }
      if (!changed) return prev
      const next = new Set(prev)
      for (const a of ancestors) next.add(a)
      return next
    })
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const cacheFileName = `${CACHE_PREFIX}${computer.hostDeviceId.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`

  const readCacheFile = useCallback(async (): Promise<{
    folders?: KbFolder[]
    notes?: KbNoteSummary[]
    iconSvgs?: Record<string, string>
  } | null> => {
    try {
      const f = new File(Paths.cache, cacheFileName)
      if (!f.exists) return null
      const raw = await f.text()
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  }, [cacheFileName])

  const writeCacheFile = useCallback(
    (payload: { folders: KbFolder[]; notes: KbNoteSummary[]; iconSvgs: Record<string, string> }) => {
      try {
        const f = new File(Paths.cache, cacheFileName)
        f.write(JSON.stringify(payload))
      } catch {
        /* non-fatal cache write */
      }
    },
    [cacheFileName],
  )

  const rpc = useCallback(
    <T = any>(endpoint: string, payload: Record<string, unknown> = {}, timeoutMs = 25_000) =>
      mobileRpcCall<T>(computer, identity, CHANNEL, endpoint, payload, timeoutMs),
    [computer, identity],
  )

  const fetchMissingIcons = useCallback(
    async (list: KbFolder[]) => {
      const wanted = Array.from(
        new Set(
          list
            .map(f => (f.icon ?? '').trim())
            .filter(v => v.startsWith('material:') && !iconSvgsRef.current[v]),
        ),
      )
      if (wanted.length === 0) return
      try {
        const res = await rpc<Record<string, string>>('icon/svgs', { values: wanted })
        if (mountedRef.current && res && typeof res === 'object') {
          const merged = { ...iconSvgsRef.current, ...res }
          iconSvgsRef.current = merged
          setIconSvgs(merged)
          writeCacheFile({ folders: foldersRef.current, notes: notesRef.current, iconSvgs: merged })
        }
      } catch {
        /* fallback to default folder glyph */
      }
    },
    [rpc, writeCacheFile],
  )

  const loadTree = useCallback(
    async (showSpinner = false, force = false) => {
      if (showSpinner) setLoading(true)
      setError(null)
      try {
        const res = await rpc<KbTreeResponse>('tree', force ? { force: true } : {}, 45_000)
        if (!mountedRef.current) return
        const nextFolders = Array.isArray(res.folders) ? res.folders : []
        const nextNotes = Array.isArray(res.notes) ? res.notes.filter(n => !n.isDeleted) : []
        foldersRef.current = nextFolders
        notesRef.current = nextNotes
        setFolders(nextFolders)
        setNotes(nextNotes)
        writeCacheFile({ folders: nextFolders, notes: nextNotes, iconSvgs: iconSvgsRef.current })
        void fetchMissingIcons(nextFolders)
      } catch (err) {
        if (!mountedRef.current) return
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        if (mountedRef.current) {
          setLoading(false)
          setRefreshing(false)
        }
      }
    },
    [rpc, writeCacheFile, fetchMissingIcons],
  )

  const loadTrash = useCallback(async () => {
    setTrashLoading(true)
    try {
      const res = await rpc<{ entries?: KbTrashEntry[] }>('trash/list')
      if (!mountedRef.current) return
      setTrash(Array.isArray(res?.entries) ? res.entries : [])
    } catch (err) {
      if (mountedRef.current) Alert.alert('加载回收站失败', err instanceof Error ? err.message : String(err))
    } finally {
      if (mountedRef.current) setTrashLoading(false)
    }
  }, [rpc])

  // Initial cache-first load from expo-file-system cache (no 2KB SecureStore limit)
  useEffect(() => {
    let cancelled = false
    void readCacheFile()
      .then(parsed => {
        if (cancelled || !parsed) return
        if (parsed.iconSvgs && typeof parsed.iconSvgs === 'object') {
          iconSvgsRef.current = parsed.iconSvgs
          setIconSvgs(parsed.iconSvgs)
        }
        if (Array.isArray(parsed.folders) && Array.isArray(parsed.notes)) {
          foldersRef.current = parsed.folders
          notesRef.current = parsed.notes
          setFolders(parsed.folders)
          setNotes(parsed.notes)
          setLoading(false)
        }
      })
      .finally(() => {
        if (!cancelled) void loadTree(false, false)
      })
    return () => { cancelled = true }
  }, [readCacheFile, loadTree])

  const lastRefreshSeqRef = useRef(refreshSeq)
  useEffect(() => {
    if (refreshSeq === lastRefreshSeqRef.current) return
    lastRefreshSeqRef.current = refreshSeq
    if (mode === 'trash') void loadTrash()
    else void loadTree(false, true)
  }, [refreshSeq, mode, loadTrash, loadTree])

  useEffect(() => {
    if (mode === 'trash') void loadTrash()
  }, [mode, loadTrash])

  // Debounced full-text search
  useEffect(() => {
    const q = query.trim()
    if (!q) {
      setSearchHits(null)
      setSearching(false)
      return
    }
    let active = true
    setSearching(true)
    const timer = setTimeout(() => {
      void rpc<{ query: string; hits: KbSearchHit[] }>('search', { query: q })
        .then(res => {
          if (!active) return
          setSearchHits(Array.isArray(res?.hits) ? res.hits : [])
        })
        .catch(() => {
          if (active) setSearchHits([])
        })
        .finally(() => {
          if (active) setSearching(false)
        })
    }, 280)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [query, rpc])

  // Android hardware back navigates up folder tree before exiting plugin screen
  useEffect(() => {
    if (Platform.OS !== 'android') return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (openNotePath !== null) return false
      if (query.trim() !== '') {
        setQuery('')
        return true
      }
      if (mode === 'all' && folderPath !== '') {
        const slash = folderPath.lastIndexOf('/')
        setFolderPath(slash === -1 ? '' : folderPath.slice(0, slash))
        return true
      }
      if (mode !== 'all') {
        setMode('all')
        return true
      }
      return false
    })
    return () => sub.remove()
  }, [openNotePath, query, mode, folderPath])

  // Batch-load vault image assets referenced in opened note body
  const loadNoteAssets = useCallback(
    async (markdown: string) => {
      const names = extractMasscodeAssetNames(markdown)
      if (names.length === 0) return
      const missing = names.filter(n => !assetCacheRef.current[n])
      if (missing.length === 0) {
        setNoteAssets({ ...assetCacheRef.current })
        return
      }
      try {
        for (let i = 0; i < missing.length; i += 10) {
          const chunk = missing.slice(i, i + 10)
          const res = await rpc<Record<string, { mime: string; base64: string }>>('asset/read', { names: chunk }, 30_000)
          if (!mountedRef.current) return
          if (res && typeof res === 'object') {
            for (const [name, data] of Object.entries(res)) {
              if (data?.base64 && data?.mime) {
                assetCacheRef.current[name] = `data:${data.mime};base64,${data.base64}`
              }
            }
          }
        }
        if (mountedRef.current) setNoteAssets({ ...assetCacheRef.current })
      } catch {
        /* show fallback alt text */
      }
    },
    [rpc],
  )

  const openNote = useCallback(
    async (path: string, startInEdit = false) => {
      const seq = (noteLoadSeqRef.current += 1)
      setOpenNotePath(path)
      setNoteDetail(null)
      setNoteLoading(true)
      setEditing(startInEdit)
      setNoteMenuOpen(false)
      try {
        const detail = await rpc<KbNoteDetail>('note', { path })
        if (!mountedRef.current || noteLoadSeqRef.current !== seq) return
        setNoteDetail(detail)
        setDraftName(detail.meta.name)
        setDraftBody(detail.body)
        setSelection({ start: detail.body.length, end: detail.body.length })
        void loadNoteAssets(detail.body)
      } catch (err) {
        if (!mountedRef.current || noteLoadSeqRef.current !== seq) return
        Alert.alert('打开笔记失败', err instanceof Error ? err.message : String(err))
        setOpenNotePath(null)
      } finally {
        if (mountedRef.current && noteLoadSeqRef.current === seq) setNoteLoading(false)
      }
    },
    [rpc, loadNoteAssets],
  )

  const isDirty = noteDetail !== null && (draftBody !== noteDetail.body || draftName.trim() !== noteDetail.meta.name)

  const saveCurrentNote = useCallback(
    async (forceOverwrite = false): Promise<boolean> => {
      if (!noteDetail) return false
      const trimmedTitle = draftName.trim()
      const nameCheck = validateKbName(trimmedTitle, '笔记')
      if (!nameCheck.ok) {
        Alert.alert('标题不合法', nameCheck.error)
        return false
      }
      setSaving(true)
      try {
        let targetPath = noteDetail.path
        let currentMtime = noteDetail.mtimeMs

        if (nameCheck.value !== noteDetail.meta.name) {
          const renamed = await rpc<{ path: string; name: string }>('note/rename', {
            path: targetPath,
            name: nameCheck.value,
          })
          targetPath = renamed.path
          const refreshed = await rpc<KbNoteDetail>('note', { path: targetPath })
          currentMtime = refreshed.mtimeMs
        }

        const saved = await rpc<KbNoteDetail>('note/save', {
          path: targetPath,
          body: draftBody,
          mtimeMs: forceOverwrite ? undefined : currentMtime,
        })
        if (!mountedRef.current) return true
        setOpenNotePath(saved.path)
        setNoteDetail(prev => ({
          path: saved.path,
          mtimeMs: saved.mtimeMs,
          meta: saved.meta,
          fields: prev?.fields ?? {},
          body: saved.body,
        }))
        setDraftName(saved.meta.name)
        setDraftBody(saved.body)
        void loadNoteAssets(saved.body)
        void loadTree(false)
        return true
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        if (!forceOverwrite && msg.includes('外部修改')) {
          Alert.alert(
            '文件已被电脑端修改',
            '是否重新加载最新内容？（重新加载会放弃本次未保存的编辑）',
            [
              { text: '取消', style: 'cancel' },
              {
                text: '重新加载',
                onPress: () => { void openNote(noteDetail.path, false) },
              },
            ],
          )
        } else {
          Alert.alert('保存失败', msg)
        }
        return false
      } finally {
        if (mountedRef.current) setSaving(false)
      }
    },
    [noteDetail, draftName, draftBody, rpc, loadNoteAssets, loadTree, openNote],
  )

  const selectNote = useCallback(
    (path: string, startInEdit = false) => {
      if (openNotePath === path && !startInEdit && noteDetail !== null) return
      if (editing && isDirty && openNotePath !== path) {
        Alert.alert('有未保存的修改', '切换笔记前要保存当前修改吗？', [
          { text: '继续编辑', style: 'cancel' },
          {
            text: '放弃并切换',
            style: 'destructive',
            onPress: () => { void openNote(path, startInEdit) },
          },
          {
            text: '保存并切换',
            onPress: () => {
              void saveCurrentNote().then(ok => {
                if (ok && mountedRef.current) void openNote(path, startInEdit)
              })
            },
          },
        ])
        return
      }
      void openNote(path, startInEdit)
    },
    [openNotePath, noteDetail, editing, isDirty, openNote, saveCurrentNote],
  )

  const closeNoteModal = useCallback(() => {
    if (editing && isDirty) {
      Alert.alert('有未保存的修改', '离开前要保存这篇笔记吗？', [
        { text: '继续编辑', style: 'cancel' },
        {
          text: '放弃修改',
          style: 'destructive',
          onPress: () => {
            setEditing(false)
            setOpenNotePath(null)
            setNoteDetail(null)
          },
        },
        {
          text: '保存并关闭',
          onPress: () => {
            void saveCurrentNote().then(ok => {
              if (ok && mountedRef.current) {
                setEditing(false)
                setOpenNotePath(null)
                setNoteDetail(null)
              }
            })
          },
        },
      ])
      return
    }
    setEditing(false)
    setOpenNotePath(null)
    setNoteDetail(null)
  }, [editing, isDirty, saveCurrentNote])

  const toggleNoteFavorite = useCallback(
    async (path: string, current: boolean, mtimeMs?: number) => {
      try {
        let useMtime = mtimeMs
        if (useMtime === undefined) {
          const fresh = await rpc<KbNoteDetail>('note', { path })
          useMtime = fresh.mtimeMs
        }
        const saved = await rpc<KbNoteDetail>('note/save', {
          path,
          fields: { isFavorites: current ? 0 : 1 },
          mtimeMs: useMtime,
        })
        if (!mountedRef.current) return
        if (noteDetail?.path === path) {
          setNoteDetail(prev => prev ? { ...prev, mtimeMs: saved.mtimeMs, meta: saved.meta } : prev)
        }
        setNotes(prev => prev.map(n => (n.path === path ? { ...n, isFavorites: !current, mtimeMs: saved.mtimeMs } : n)))
      } catch (err) {
        Alert.alert('更新收藏失败', err instanceof Error ? err.message : String(err))
      }
    },
    [rpc, noteDetail],
  )

  const cycleTaskStatus = useCallback(
    async (path: string, current: TaskStatus | null | undefined) => {
      const next = TASK_STATUS_META[normalizeTaskStatus(current)].next
      setNotes(prev => prev.map(n => (n.path === path ? { ...n, taskStatus: next } : n)))
      if (noteDetail?.path === path) {
        setNoteDetail(prev => prev ? { ...prev, meta: { ...prev.meta, taskStatus: next } } : prev)
      }
      try {
        await rpc('note/status', { path, status: next })
        if (noteDetail?.path === path) {
          const refreshed = await rpc<KbNoteDetail>('note', { path })
          if (mountedRef.current) setNoteDetail(refreshed)
        }
        void loadTree(false)
      } catch (err) {
        Alert.alert('更新状态失败', err instanceof Error ? err.message : String(err))
        void loadTree(false)
      }
    },
    [rpc, noteDetail, loadTree],
  )

  const toggleNoteKind = useCallback(
    async (path: string, currentIsTask: boolean) => {
      setBusyLabel(currentIsTask ? '正在转为普通笔记…' : '正在转为任务…')
      try {
        await rpc('note/kind', { path, isTask: !currentIsTask })
        if (noteDetail?.path === path) {
          const refreshed = await rpc<KbNoteDetail>('note', { path })
          if (mountedRef.current) setNoteDetail(refreshed)
        }
        await loadTree(false)
      } catch (err) {
        Alert.alert('切换类型失败', err instanceof Error ? err.message : String(err))
      } finally {
        if (mountedRef.current) setBusyLabel(null)
      }
    },
    [rpc, noteDetail, loadTree],
  )

  const deleteNoteToTrash = useCallback(
    (path: string, name: string) => {
      Alert.alert('移入回收站', `确定将「${name}」移入回收站吗？`, [
        { text: '取消', style: 'cancel' },
        {
          text: '移入回收站',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusyLabel('正在删除…')
              try {
                await rpc('note/delete', { path })
                if (openNotePath === path) {
                  setEditing(false)
                  setOpenNotePath(null)
                  setNoteDetail(null)
                }
                await loadTree(false)
              } catch (err) {
                Alert.alert('删除失败', err instanceof Error ? err.message : String(err))
              } finally {
                if (mountedRef.current) setBusyLabel(null)
              }
            })()
          },
        },
      ])
    },
    [rpc, openNotePath, loadTree],
  )

  const deleteFolderWithConfirm = useCallback(
    (folder: KbFolder) => {
      Alert.alert(
        '删除文件夹',
        `确定删除「${folder.name}」吗？文件夹内的所有笔记都会自动移入回收站，不会直接丢失。`,
        [
          { text: '取消', style: 'cancel' },
          {
            text: '删除',
            style: 'destructive',
            onPress: () => {
              void (async () => {
                setBusyLabel('正在删除文件夹…')
                try {
                  await rpc('folder/delete', { path: folder.path })
                  if (folderPath === folder.path || folderPath.startsWith(`${folder.path}/`)) {
                    setFolderPath(folder.parentPath)
                  }
                  setExpandedFolders(prev => pruneExpandedPathsAfterDelete(prev, folder.path))
                  if (openNotePath && openNotePath.startsWith(`${folder.path}/`)) {
                    setEditing(false)
                    setOpenNotePath(null)
                    setNoteDetail(null)
                  }
                  await loadTree(false)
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
    },
    [rpc, folderPath, openNotePath, loadTree],
  )

  const openPrompt = (cfg: NonNullable<typeof promptDialog>) => {
    setPromptValue(cfg.initial)
    setPromptDialog(cfg)
  }

  const promptCreateNote = (asTask: boolean, explicitFolder?: string) => {
    setAddSheetOpen(false)
    const targetFolder = explicitFolder !== undefined
      ? explicitFolder
      : isSplit
        ? ''
        : mode === 'all'
          ? folderPath
          : ''
    openPrompt({
      title: asTask ? '新建任务' : '新建笔记',
      placeholder: asTask ? '输入任务标题' : '输入笔记标题',
      initial: '',
      confirmLabel: '创建并编辑',
      kind: '笔记',
      onSubmit: async (title) => {
        const created = await rpc<{ path: string }>('note/create', {
          folderPath: targetFolder,
          name: title,
          body: `# ${title}\n\n`,
          asTask,
        })
        if (targetFolder) expandFolderAncestors(targetFolder)
        await loadTree(false)
        void openNote(created.path, true)
      },
    })
  }

  const promptCreateFolder = (explicitParent?: string) => {
    setAddSheetOpen(false)
    const parent = explicitParent !== undefined
      ? explicitParent
      : isSplit
        ? ''
        : mode === 'all'
          ? folderPath
          : ''
    openPrompt({
      title: '新建文件夹',
      placeholder: '输入文件夹名称',
      initial: '',
      confirmLabel: '创建',
      kind: '文件夹',
      onSubmit: async (name) => {
        await rpc('folder/create', { parentPath: parent, name })
        if (parent) expandFolderAncestors(parent)
        await loadTree(false)
      },
    })
  }

  const promptRenameNote = (path: string, currentName: string) => {
    openPrompt({
      title: '重命名笔记',
      placeholder: '输入新标题',
      initial: currentName,
      confirmLabel: '保存',
      kind: '笔记',
      onSubmit: async (name) => {
        const res = await rpc<{ path: string }>('note/rename', { path, name })
        await loadTree(false)
        if (openNotePath === path) {
          void openNote(res.path, editing)
        }
      },
    })
  }

  const promptRenameFolder = (folder: KbFolder) => {
    openPrompt({
      title: '重命名文件夹',
      placeholder: '输入新名称',
      initial: folder.name,
      confirmLabel: '保存',
      kind: '文件夹',
      onSubmit: async (name) => {
        const res = await rpc<{ path: string }>('folder/rename', { path: folder.path, name })
        if (folderPath === folder.path) setFolderPath(res.path)
        setExpandedFolders(prev => remapExpandedPathsAfterRename(prev, folder.path, res.path))
        if (openNotePath && openNotePath.startsWith(`${folder.path}/`)) {
          const nextNotePath = `${res.path}${openNotePath.slice(folder.path.length)}`
          setOpenNotePath(nextNotePath)
          setNoteDetail(prev => (prev ? { ...prev, path: nextNotePath } : prev))
        }
        await loadTree(false)
      },
    })
  }

  const executeMove = async (destFolderPath: string) => {
    if (!moveTarget) return
    const target = moveTarget
    setMoveTarget(null)
    setBusyLabel('正在移动…')
    try {
      if (target.kind === 'note') {
        const res = await rpc<{ path: string }>('note/move', { path: target.path, folderPath: destFolderPath })
        if (openNotePath === target.path) {
          setOpenNotePath(res.path)
          const refreshed = await rpc<KbNoteDetail>('note', { path: res.path })
          if (mountedRef.current) setNoteDetail(refreshed)
        }
      } else {
        await rpc('folder/move', { path: target.path, parentPath: destFolderPath })
        if (folderPath === target.path || folderPath.startsWith(`${target.path}/`)) {
          setFolderPath('')
        }
      }
      await loadTree(false)
    } catch (err) {
      Alert.alert('移动失败', err instanceof Error ? err.message : String(err))
    } finally {
      if (mountedRef.current) setBusyLabel(null)
    }
  }

  const insertImageFromLibrary = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        base64: true,
        quality: 0.82,
      })
      if (res.canceled || !res.assets?.[0]) return
      const asset = res.assets[0]
      if (!asset.base64) {
        Alert.alert('无法读取图片', '请重新选择一张图片')
        return
      }
      const mime = asset.mimeType && asset.mimeType.startsWith('image/') ? asset.mimeType : 'image/jpeg'
      setUploadingImage(true)
      const uploaded = await rpc<{ name: string; markdown: string }>('asset/write', {
        mime,
        base64: asset.base64,
      }, 45_000)
      if (!mountedRef.current) return
      assetCacheRef.current[uploaded.name] = `data:${mime};base64,${asset.base64}`
      setNoteAssets({ ...assetCacheRef.current })
      const ins = insertMarkdownAt(draftBody, selection.start, selection.end, `\n${uploaded.markdown}\n`, '')
      setDraftBody(ins.text)
      setSelection({ start: ins.cursor, end: ins.cursor })
    } catch (err) {
      Alert.alert('插图失败', err instanceof Error ? err.message : String(err))
    } finally {
      if (mountedRef.current) setUploadingImage(false)
    }
  }

  const applySnippet = (prefix: string, suffix = '', placeholder = '') => {
    const ins = insertMarkdownAt(draftBody, selection.start, selection.end, prefix, suffix, placeholder)
    setDraftBody(ins.text)
    setSelection({ start: ins.cursor, end: ins.cursor })
  }

  // Derived data
  const recursiveCounts = useMemo(() => buildRecursiveFolderCounts(folders, notes), [folders, notes])
  const taskCounts = useMemo(() => {
    const tasks = notes.filter(n => n.isTask)
    return {
      all: tasks.length,
      todo: tasks.filter(n => normalizeTaskStatus(n.taskStatus) === 'todo').length,
      doing: tasks.filter(n => normalizeTaskStatus(n.taskStatus) === 'doing').length,
      done: tasks.filter(n => normalizeTaskStatus(n.taskStatus) === 'done').length,
    }
  }, [notes])
  const favCount = useMemo(() => notes.filter(n => n.isFavorites).length, [notes])

  const breadcrumbs = useMemo(() => {
    if (!folderPath) return []
    const parts = folderPath.split('/')
    return parts.map((name, idx) => ({
      name,
      path: parts.slice(0, idx + 1).join('/'),
    }))
  }, [folderPath])

  const rows = useMemo<ListRow[]>(() => {
    if (searchHits !== null) {
      return searchHits.map(hit => ({ kind: 'note', note: hit, snippet: hit.snippet }))
    }
    if (mode === 'trash') {
      return trash.map(entry => ({ kind: 'trash', entry }))
    }
    if (mode === 'tasks') {
      const list = sortNotes(
        notes.filter(n => {
          if (!n.isTask) return false
          if (taskFilter === 'all') return true
          return normalizeTaskStatus(n.taskStatus) === taskFilter
        }),
      )
      return list.map(note => ({ kind: 'note', note }))
    }
    if (mode === 'favorites') {
      return sortNotes(notes.filter(n => n.isFavorites)).map(note => ({ kind: 'note', note }))
    }
    const childFolders = sortFolders(folders.filter(f => f.parentPath === folderPath))
    const childNotes = sortNotes(notes.filter(n => n.folderPath === folderPath))
    return [
      ...childFolders.map(folder => ({
        kind: 'folder' as const,
        folder,
        totalNotes: recursiveCounts.get(folder.path) ?? folder.noteCount,
      })),
      ...childNotes.map(note => ({ kind: 'note' as const, note })),
    ]
  }, [searchHits, mode, trash, notes, taskFilter, folders, folderPath, recursiveCounts])

  const treeRows = useMemo<KbTreeRow[]>(
    () => flattenKbTree(folders, notes, expandedFolders, recursiveCounts),
    [folders, notes, expandedFolders, recursiveCounts],
  )

  const renderedMarkdown = useMemo(() => {
    const source = editing ? draftBody : (noteDetail?.body ?? '')
    return rewriteMasscodeImages(source, noteAssets)
  }, [editing, draftBody, noteDetail?.body, noteAssets])

  const canvas = dark ? p.main : p.sidebar

  const renderNoteMenuModal = () => (
    <Modal visible={noteMenuOpen} transparent animationType="fade" onRequestClose={() => setNoteMenuOpen(false)}>
      <Pressable style={styles.scrim} onPress={() => setNoteMenuOpen(false)}>
        <View style={[styles.sheet, { backgroundColor: p.card, borderColor: p.line, marginBottom: Math.max(insets.bottom, 12) }]}>
          {noteDetail ? (
            <>
              <Pressable
                onPress={() => {
                  setNoteMenuOpen(false)
                  promptRenameNote(noteDetail.path, noteDetail.meta.name)
                }}
                style={styles.sheetRow}
              >
                <Text style={[typeScale.settingsRow, { color: p.ink }]}>重命名</Text>
              </Pressable>
              <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
              <Pressable
                onPress={() => {
                  setNoteMenuOpen(false)
                  const curFolder = noteDetail.path.includes('/')
                    ? noteDetail.path.slice(0, noteDetail.path.lastIndexOf('/'))
                    : ''
                  setMoveTarget({ kind: 'note', path: noteDetail.path, name: noteDetail.meta.name, currentFolder: curFolder })
                }}
                style={styles.sheetRow}
              >
                <Text style={[typeScale.settingsRow, { color: p.ink }]}>移动到其他文件夹</Text>
              </Pressable>
              <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
              <Pressable
                onPress={() => {
                  setNoteMenuOpen(false)
                  void toggleNoteKind(noteDetail.path, noteDetail.meta.isTask)
                }}
                style={styles.sheetRow}
              >
                <Text style={[typeScale.settingsRow, { color: p.ink }]}>
                  {noteDetail.meta.isTask ? '转为普通笔记' : '转为任务笔记'}
                </Text>
              </Pressable>
              <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
              <Pressable
                onPress={() => {
                  setNoteMenuOpen(false)
                  void Clipboard.setStringAsync(noteDetail.body).then(() => {
                    Alert.alert('已复制', 'Markdown 正文已复制到剪贴板')
                  })
                }}
                style={styles.sheetRow}
              >
                <Text style={[typeScale.settingsRow, { color: p.ink }]}>复制 Markdown 正文</Text>
              </Pressable>
              <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
              <Pressable
                onPress={() => {
                  setNoteMenuOpen(false)
                  void Share.share({ title: noteDetail.meta.name, message: `# ${noteDetail.meta.name}\n\n${noteDetail.body}` })
                }}
                style={styles.sheetRow}
              >
                <Text style={[typeScale.settingsRow, { color: p.ink }]}>系统分享</Text>
              </Pressable>
              <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
              <Pressable
                onPress={() => {
                  setNoteMenuOpen(false)
                  deleteNoteToTrash(noteDetail.path, noteDetail.meta.name)
                }}
                style={styles.sheetRow}
              >
                <Text style={[typeScale.settingsRow, { color: p.danger }]}>移入回收站</Text>
              </Pressable>
            </>
          ) : null}
        </View>
      </Pressable>
    </Modal>
  )

  const renderNotePane = (embedded: boolean) => (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: p.main }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      {/* Reader / Editor Header */}
      <View
        style={[
          styles.readerHeader,
          {
            paddingTop: embedded ? 8 : insets.top + 8,
            backgroundColor: p.main,
            borderBottomColor: p.line,
          },
        ]}
      >
        {embedded ? (
          <Pressable
            onPress={() => setSidebarCollapsed(v => !v)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={sidebarCollapsed ? '展开目录' : '收起目录'}
            style={({ pressed }) => [
              styles.headerIconBtn,
              styles.sidebarToggleBtn,
              {
                backgroundColor: sidebarCollapsed ? `${accent}18` : 'transparent',
                opacity: pressed ? 0.75 : 1,
              },
            ]}
          >
            <SidebarGlyph color={sidebarCollapsed ? accent : p.ink2} collapsed={sidebarCollapsed} />
          </Pressable>
        ) : (
          <Pressable onPress={closeNoteModal} hitSlop={10} style={styles.headerIconBtn}>
            <ChevronLeftIcon size={22} color={p.ink} />
          </Pressable>
        )}

        <View style={{ flex: 1, minWidth: 0, marginHorizontal: 8 }}>
          {openNotePath !== null ? (
            <>
              <Text numberOfLines={1} style={[typeScale.headerTitle, { color: p.ink, fontSize: 16 }]}>
                {editing ? '编辑笔记' : (noteDetail?.meta.name ?? '加载中…')}
              </Text>
              {noteDetail ? (
                <Text numberOfLines={1} style={[typeScale.caption, { color: p.ink3 }]}>
                  {noteDetail.path.includes('/') ? noteDetail.path.slice(0, noteDetail.path.lastIndexOf('/')) : '根目录'}
                  {' · '}
                  {countReadableChars(editing ? draftBody : noteDetail.body)} 字
                </Text>
              ) : null}
            </>
          ) : (
            <Text numberOfLines={1} style={[typeScale.caption, { color: p.ink3 }]}>
              {sidebarCollapsed ? '目录已收起 · 点击左侧图标展开' : '知识库阅读区'}
            </Text>
          )}
        </View>

        {noteDetail ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {!editing ? (
              <>
                <Pressable
                  onPress={() => void toggleNoteFavorite(noteDetail.path, noteDetail.meta.isFavorites, noteDetail.mtimeMs)}
                  hitSlop={8}
                  style={styles.headerIconBtn}
                >
                  <StarGlyph
                    filled={noteDetail.meta.isFavorites}
                    color={noteDetail.meta.isFavorites ? '#f59e0b' : p.ink3}
                  />
                </Pressable>
                <Pressable
                  onPress={() => setEditing(true)}
                  style={[styles.primaryChipBtn, { backgroundColor: `${accent}18` }]}
                >
                  <EditGlyph color={accent} size={14} />
                  <Text style={[typeScale.caption, { color: accent, fontWeight: '700' }]}>编辑</Text>
                </Pressable>
                <Pressable onPress={() => setNoteMenuOpen(true)} hitSlop={8} style={styles.headerIconBtn}>
                  <DotsIcon size={20} color={p.ink} />
                </Pressable>
              </>
            ) : (
              <>
                <Pressable
                  onPress={() => setEditing(false)}
                  style={[styles.primaryChipBtn, { backgroundColor: p.card, borderWidth: StyleSheet.hairlineWidth, borderColor: p.line }]}
                >
                  <Text style={[typeScale.caption, { color: p.ink2, fontWeight: '600' }]}>预览</Text>
                </Pressable>
                <Pressable
                  disabled={saving}
                  onPress={() => {
                    void saveCurrentNote().then(ok => {
                      if (ok && mountedRef.current) setEditing(false)
                    })
                  }}
                  style={[styles.primaryChipBtn, { backgroundColor: accent, opacity: saving ? 0.6 : 1 }]}
                >
                  {saving ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Text style={[typeScale.caption, { color: '#fff', fontWeight: '700' }]}>保存</Text>
                  )}
                </Pressable>
              </>
            )}
          </View>
        ) : null}
      </View>

      {/* Reader / Editor Body */}
      {embedded && openNotePath === null ? (
        <View style={styles.splitEmptyPane}>
          <View style={[styles.splitEmptyBadge, { backgroundColor: `${accent}14` }]}>
            <NoteGlyph color={accent} size={30} />
          </View>
          <Text style={[typeScale.headerTitle, { color: p.ink, fontSize: 17, marginTop: 14 }]}>
            选择一篇笔记开始阅读
          </Text>
          <Text style={[typeScale.caption, { color: p.ink3, marginTop: 6, textAlign: 'center', lineHeight: 20 }]}>
            在左侧目录展开文件夹下钻，点击具体笔记即可在此展示内容
          </Text>
          <Pressable
            onPress={() => promptCreateNote(false, '')}
            style={[styles.emptyBtn, { backgroundColor: `${accent}1A`, borderColor: `${accent}55`, marginTop: 18 }]}
          >
            <Text style={[typeScale.caption, { color: accent, fontWeight: '600' }]}>+ 在根目录新建笔记</Text>
          </Pressable>
        </View>
      ) : noteLoading || !noteDetail ? (
        <View style={styles.center}>
          <ActivityIndicator color={accent} />
          <Text style={[typeScale.caption, { color: p.ink3, marginTop: 10 }]}>正在读取笔记…</Text>
        </View>
      ) : editing ? (
        <>
          <View style={[styles.titleEditWrap, { borderBottomColor: p.line, paddingHorizontal: embedded ? 28 : 16 }]}>
            <TextInput
              value={draftName}
              onChangeText={setDraftName}
              placeholder="笔记标题"
              placeholderTextColor={p.ink3}
              style={[styles.titleEditInput, { color: p.ink }]}
            />
          </View>
          <TextInput
            value={draftBody}
            onChangeText={setDraftBody}
            onSelectionChange={e => setSelection(e.nativeEvent.selection)}
            multiline
            textAlignVertical="top"
            placeholder="开始用 Markdown 记录…"
            placeholderTextColor={p.ink3}
            style={[
              styles.bodyEditor,
              {
                color: p.ink,
                paddingHorizontal: embedded ? 28 : 16,
                fontFamily: Platform.OS === 'ios' ? 'Menlo' : MONO,
              },
            ]}
          />
          <View
            style={[
              styles.toolbar,
              {
                backgroundColor: p.card,
                borderTopColor: p.line,
                paddingBottom: Math.max(insets.bottom, 6),
              },
            ]}
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ flexGrow: 0, flexShrink: 0 }}
              contentContainerStyle={{ gap: 6, paddingHorizontal: 10, alignItems: 'center' }}
            >
              {[
                { label: 'H2', onPress: () => applySnippet('\n## ', '', '小标题') },
                { label: '粗体', onPress: () => applySnippet('**', '**', '文字') },
                { label: '列表', onPress: () => applySnippet('\n- ', '', '条目') },
                { label: '待办', onPress: () => applySnippet('\n- [ ] ', '', '待办事项') },
                { label: '代码', onPress: () => applySnippet('`', '`', 'code') },
                { label: '代码块', onPress: () => applySnippet('\n```\n', '\n```\n', '') },
                { label: '引用', onPress: () => applySnippet('\n> ', '', '引用内容') },
              ].map(btn => (
                <Pressable
                  key={btn.label}
                  onPress={btn.onPress}
                  style={[styles.toolBtn, { backgroundColor: p.main, borderColor: p.line }]}
                >
                  <Text style={[typeScale.caption, { color: p.ink, fontWeight: '600' }]}>{btn.label}</Text>
                </Pressable>
              ))}
              <Pressable
                disabled={uploadingImage}
                onPress={() => void insertImageFromLibrary()}
                style={[styles.toolBtn, { backgroundColor: `${accent}18`, borderColor: `${accent}55` }]}
              >
                <Text style={[typeScale.caption, { color: accent, fontWeight: '700' }]}>
                  {uploadingImage ? '上传中…' : '插入图片'}
                </Text>
              </Pressable>
            </ScrollView>
          </View>
        </>
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{
            paddingHorizontal: embedded ? 32 : 16,
            paddingTop: embedded ? 20 : 16,
            paddingBottom: Math.max(insets.bottom, 24) + 32,
          }}
        >
          <View style={embedded ? styles.splitReaderInner : undefined}>
            {/* Note meta strip */}
            <View style={styles.readerMetaCard}>
              {noteDetail.meta.isTask ? (
                <Pressable
                  onPress={() => void cycleTaskStatus(noteDetail.path, noteDetail.meta.taskStatus)}
                  style={[
                    styles.statusBadge,
                    {
                      backgroundColor: TASK_STATUS_META[normalizeTaskStatus(noteDetail.meta.taskStatus)].bg,
                    },
                  ]}
                >
                  <TaskBox
                    status={normalizeTaskStatus(noteDetail.meta.taskStatus)}
                    onPress={() => void cycleTaskStatus(noteDetail.path, noteDetail.meta.taskStatus)}
                  />
                  <Text
                    style={[
                      typeScale.caption,
                      {
                        color: TASK_STATUS_META[normalizeTaskStatus(noteDetail.meta.taskStatus)].color,
                        fontWeight: '700',
                      },
                    ]}
                  >
                    {TASK_STATUS_META[normalizeTaskStatus(noteDetail.meta.taskStatus)].label}（点此切换）
                  </Text>
                </Pressable>
              ) : null}

              {noteDetail.meta.tags.map(tag => (
                <View key={tag} style={[styles.pillTag, { backgroundColor: `${accent}16`, paddingHorizontal: 8, paddingVertical: 3 }]}>
                  <Text style={[typeScale.caption, { color: accent }]}>#{tag}</Text>
                </View>
              ))}

              <Text style={[typeScale.caption, { color: p.ink3 }]}>
                更新于 {formatKbDate(noteDetail.meta.updatedAt ?? noteDetail.mtimeMs)}
              </Text>
            </View>

            {renderedMarkdown.trim() === '' ? (
              <Pressable onPress={() => setEditing(true)} style={{ paddingVertical: 40, alignItems: 'center' }}>
                <Text style={[typeScale.settingsRow, { color: p.ink3 }]}>这篇笔记还是空的，点这里开始写…</Text>
              </Pressable>
            ) : (
              <Markdown
                text={renderedMarkdown}
                p={p}
                textColor={p.ink}
                bg={p.main}
                fontSize={16}
                lineHeight={26}
              />
            )}
          </View>
        </ScrollView>
      )}
    </KeyboardAvoidingView>
  )

  const renderTreeSidebar = () => {
    const showTree = searchHits === null && mode === 'all'
    return (
      <View
        style={[
          styles.sidebarPane,
          {
            width: sidebarWidth + insets.left,
            paddingLeft: insets.left,
            backgroundColor: canvas,
            borderRightColor: p.line,
          },
        ]}
      >
        {/* Compact Search + New (+) */}
        <View style={[styles.topRow, styles.sidebarTopRow]}>
          <View style={[styles.searchBox, styles.sidebarSearchBox, { backgroundColor: p.card, borderColor: p.line }]}>
            <SearchIcon size={14} color={p.ink3} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="搜索标题或正文…"
              placeholderTextColor={p.ink3}
              style={[styles.searchInput, { color: p.ink, fontSize: 13.5 }]}
              returnKeyType="search"
              autoCapitalize="none"
              autoCorrect={false}
            />
            {searching ? <ActivityIndicator size="small" color={accent} /> : null}
            {query !== '' && !searching ? (
              <Pressable onPress={() => setQuery('')} hitSlop={8}>
                <CloseIcon size={14} color={p.ink3} />
              </Pressable>
            ) : null}
          </View>
          <Pressable
            onPress={() => setAddSheetOpen(true)}
            accessibilityLabel="新建"
            style={({ pressed }) => [styles.addBtn, styles.sidebarAddBtn, { backgroundColor: accent, opacity: pressed ? 0.85 : 1 }]}
          >
            <PlusIcon size={17} color="#fff" />
          </Pressable>
        </View>

        {/* Mode tabs (hidden while searching) */}
        {searchHits === null ? (
          <View style={[styles.chipBarWrap, { marginBottom: 6 }]}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[styles.modeRow, { paddingHorizontal: 10, gap: 6 }]}
              style={styles.horizontalStrip}
            >
              {([
                { id: 'all', label: `全部 (${notes.length})` },
                { id: 'tasks', label: `任务 (${taskCounts.all})` },
                { id: 'favorites', label: `收藏 (${favCount})` },
                { id: 'trash', label: '回收站' },
              ] as Array<{ id: ViewMode; label: string }>).map(tab => {
                const active = mode === tab.id
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => setMode(tab.id)}
                    style={[
                      styles.modeChip,
                      styles.sidebarModeChip,
                      {
                        backgroundColor: active ? accent : p.card,
                        borderColor: active ? accent : p.line,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        typeScale.caption,
                        { color: active ? '#fff' : p.ink2, fontWeight: active ? '700' : '500', includeFontPadding: false },
                      ]}
                    >
                      {tab.label}
                    </Text>
                  </Pressable>
                )
              })}
            </ScrollView>
          </View>
        ) : (
          <View style={[styles.searchMeta, { paddingHorizontal: 12 }]}>
            <Text style={[typeScale.caption, { color: p.ink3 }]}>
              全文检索「{query.trim()}」· 命中 {searchHits.length} 篇
            </Text>
          </View>
        )}

        {/* Sub-bar for tasks or trash */}
        {searchHits === null && mode === 'tasks' ? (
          <View style={[styles.chipBarWrap, { marginBottom: 6 }]}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[styles.crumbsRow, { paddingHorizontal: 10 }]}
              style={styles.horizontalStrip}
            >
              {([
                { id: 'all', label: `全部 ${taskCounts.all}` },
                { id: 'todo', label: `待办 ${taskCounts.todo}` },
                { id: 'doing', label: `进行中 ${taskCounts.doing}` },
                { id: 'done', label: `已完成 ${taskCounts.done}` },
              ] as Array<{ id: TaskFilter; label: string }>).map(f => {
                const active = taskFilter === f.id
                return (
                  <Pressable
                    key={f.id}
                    onPress={() => setTaskFilter(f.id)}
                    style={[
                      styles.crumbChip,
                      {
                        marginRight: 6,
                        backgroundColor: active ? `${accent}1A` : p.card,
                        borderColor: active ? accent : p.line,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        typeScale.caption,
                        { color: active ? accent : p.ink2, fontWeight: active ? '600' : '400', includeFontPadding: false },
                      ]}
                    >
                      {f.label}
                    </Text>
                  </Pressable>
                )
              })}
            </ScrollView>
          </View>
        ) : null}

        {searchHits === null && mode === 'trash' && trash.length > 0 ? (
          <View style={[styles.trashBar, { paddingHorizontal: 12 }]}>
            <Text style={[typeScale.caption, { color: p.ink3 }]}>共 {trash.length} 篇</Text>
            <Pressable
              onPress={() => {
                Alert.alert('清空回收站', `确定永久删除全部 ${trash.length} 篇笔记吗？此操作无法撤销。`, [
                  { text: '取消', style: 'cancel' },
                  {
                    text: '清空',
                    style: 'destructive',
                    onPress: () => {
                      void (async () => {
                        setBusyLabel('正在清空回收站…')
                        try {
                          await rpc('trash/empty')
                          setTrash([])
                        } catch (err) {
                          Alert.alert('清空失败', err instanceof Error ? err.message : String(err))
                        } finally {
                          if (mountedRef.current) setBusyLabel(null)
                        }
                      })()
                    },
                  },
                ])
              }}
            >
              <Text style={[typeScale.caption, { color: p.danger, fontWeight: '600' }]}>清空回收站</Text>
            </Pressable>
          </View>
        ) : null}

        {error ? (
          <Pressable
            onPress={() => void loadTree(true)}
            style={[styles.errorBanner, { marginHorizontal: 10, backgroundColor: `${p.danger}16`, borderColor: `${p.danger}44` }]}
          >
            <Text numberOfLines={2} style={[typeScale.caption, { color: p.danger, flex: 1 }]}>连接失败：{error}</Text>
            <Text style={[typeScale.caption, { color: p.danger, fontWeight: '700' }]}>重试</Text>
          </Pressable>
        ) : null}

        {/* Tree / Filtered list */}
        {(loading && notes.length === 0 && folders.length === 0) || (mode === 'trash' && trashLoading && trash.length === 0) ? (
          <View style={styles.center}>
            <ActivityIndicator color={accent} />
            <Text style={[typeScale.caption, { color: p.ink3, marginTop: 10 }]}>正在同步知识库…</Text>
          </View>
        ) : showTree ? (
          <FlatList<KbTreeRow>
            data={treeRows}
            keyExtractor={item => (item.kind === 'folder' ? `tf:${item.folder.path}` : `tn:${item.note.path}`)}
            contentContainerStyle={{ paddingHorizontal: 6, paddingTop: 2, paddingBottom: Math.max(insets.bottom, 16) + 20 }}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true)
                  void loadTree(false, true)
                }}
                tintColor={accent}
              />
            }
            ListEmptyComponent={
              <View style={styles.center}>
                <Text style={[typeScale.caption, { color: p.ink3 }]}>知识库还没有内容</Text>
                <Pressable
                  onPress={() => promptCreateNote(false, '')}
                  style={[styles.emptyBtn, { backgroundColor: `${accent}1A`, borderColor: `${accent}55` }]}
                >
                  <Text style={[typeScale.caption, { color: accent, fontWeight: '600' }]}>+ 新建一篇笔记</Text>
                </Pressable>
              </View>
            }
            renderItem={({ item }) => {
              const indent = Math.min(item.depth, 6) * 16
              if (item.kind === 'folder') {
                const { folder, expanded, hasChildren, totalNotes } = item
                return (
                  <Pressable
                    onPress={() => toggleFolderExpanded(folder.path)}
                    onLongPress={() => setActionItem({ kind: 'folder', folder })}
                    style={({ pressed }) => [
                      styles.treeRow,
                      {
                        paddingLeft: 6 + indent,
                        backgroundColor: pressed ? p.hover : 'transparent',
                      },
                    ]}
                  >
                    <View style={styles.treeChevronWrap}>
                      {expanded ? (
                        <ChevronDownGlyph size={14} color={hasChildren ? p.ink2 : p.ink3} />
                      ) : (
                        <ChevronRightIcon size={14} color={hasChildren ? p.ink2 : p.ink3} />
                      )}
                    </View>
                    <View style={styles.treeIconWrap}>
                      {renderFolderIcon(folder.icon, iconSvgs, accent, 16)}
                    </View>
                    <Text numberOfLines={1} style={[styles.treeFolderLabel, { color: p.ink }]}>
                      {folder.name}
                    </Text>
                    <Text style={[styles.treeCountText, { color: p.ink3 }]}>{totalNotes}</Text>
                    <Pressable
                      onPress={() => setActionItem({ kind: 'folder', folder })}
                      hitSlop={6}
                      style={styles.treeMoreBtn}
                    >
                      <DotsIcon size={15} color={p.ink3} />
                    </Pressable>
                  </Pressable>
                )
              }

              const { note } = item
              const isSelected = openNotePath === note.path
              const status = note.isTask ? normalizeTaskStatus(note.taskStatus) : null
              return (
                <Pressable
                  onPress={() => selectNote(note.path, false)}
                  onLongPress={() => setActionItem({ kind: 'note', note })}
                  style={({ pressed }) => [
                    styles.treeRow,
                    {
                      paddingLeft: 6 + indent + 18,
                      backgroundColor: isSelected ? `${accent}18` : pressed ? p.hover : 'transparent',
                    },
                  ]}
                >
                  {isSelected ? <View style={[styles.treeActiveBar, { backgroundColor: accent }]} /> : null}
                  {note.isTask && status ? (
                    <View style={{ marginRight: 6 }}>
                      <TaskBox status={status} onPress={() => void cycleTaskStatus(note.path, status)} />
                    </View>
                  ) : (
                    <View style={styles.treeIconWrap}>
                      <NoteGlyph color={isSelected ? accent : p.ink3} size={15} />
                    </View>
                  )}
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.treeNoteLabel,
                      {
                        color: isSelected ? accent : status === 'done' ? p.ink3 : p.ink,
                        fontWeight: isSelected ? '600' : '400',
                        textDecorationLine: status === 'done' ? 'line-through' : 'none',
                      },
                    ]}
                  >
                    {note.name}
                  </Text>
                  {note.isFavorites ? <StarGlyph filled color="#f59e0b" size={12} /> : null}
                  <Pressable
                    onPress={() => setActionItem({ kind: 'note', note })}
                    hitSlop={6}
                    style={styles.treeMoreBtn}
                  >
                    <DotsIcon size={15} color={isSelected ? accent : p.ink3} />
                  </Pressable>
                </Pressable>
              )
            }}
          />
        ) : (
          <FlatList<ListRow>
            data={rows}
            keyExtractor={(item, idx) =>
              item.kind === 'folder' ? `sf:${item.folder.path}` : item.kind === 'note' ? `sn:${item.note.path}` : `st:${item.entry.path}:${idx}`
            }
            contentContainerStyle={{ paddingHorizontal: 10, paddingTop: 2, paddingBottom: Math.max(insets.bottom, 16) + 20 }}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true)
                  if (mode === 'trash') void loadTrash().finally(() => setRefreshing(false))
                  else void loadTree(false, true)
                }}
                tintColor={accent}
              />
            }
            ListEmptyComponent={
              <View style={styles.center}>
                <Text style={[typeScale.caption, { color: p.ink3 }]}>
                  {searchHits !== null
                    ? '没有搜到匹配的笔记'
                    : mode === 'trash'
                      ? '回收站是空的'
                      : mode === 'favorites'
                        ? '还没有收藏的笔记'
                        : '当前筛选下没有任务'}
                </Text>
              </View>
            }
            renderItem={({ item }) => {
              if (item.kind === 'trash') {
                const { entry } = item
                return (
                  <View style={[styles.sidebarCard, { backgroundColor: p.card, borderColor: p.line }]}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={[typeScale.caption, { color: p.ink, fontWeight: '600', fontSize: 13.5 }]}>
                        {entry.name}
                      </Text>
                      <Text numberOfLines={1} style={[typeScale.caption, { color: p.ink3, marginTop: 2 }]}>
                        {entry.folderPath || '根目录'}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => {
                        void (async () => {
                          setBusyLabel('正在恢复…')
                          try {
                            await rpc('trash/restore', { path: entry.path })
                            await Promise.all([loadTrash(), loadTree(false)])
                          } catch (err) {
                            Alert.alert('恢复失败', err instanceof Error ? err.message : String(err))
                          } finally {
                            if (mountedRef.current) setBusyLabel(null)
                          }
                        })()
                      }}
                      style={[styles.trashActionBtn, { backgroundColor: `${accent}18` }]}
                    >
                      <Text style={[typeScale.caption, { color: accent, fontWeight: '600' }]}>恢复</Text>
                    </Pressable>
                  </View>
                )
              }
              if (item.kind !== 'note') return null
              const { note, snippet } = item
              const isSelected = openNotePath === note.path
              const status = note.isTask ? normalizeTaskStatus(note.taskStatus) : null
              const statusMeta = status ? TASK_STATUS_META[status] : null
              return (
                <Pressable
                  onPress={() => selectNote(note.path, false)}
                  onLongPress={() => setActionItem({ kind: 'note', note })}
                  style={({ pressed }) => [
                    styles.sidebarCard,
                    {
                      backgroundColor: isSelected ? `${accent}16` : p.card,
                      borderColor: isSelected ? accent : p.line,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  {note.isTask && status ? (
                    <TaskBox status={status} onPress={() => void cycleTaskStatus(note.path, status)} />
                  ) : null}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Text
                        numberOfLines={1}
                        style={[
                          typeScale.caption,
                          {
                            fontSize: 13.5,
                            color: isSelected ? accent : status === 'done' ? p.ink3 : p.ink,
                            fontWeight: '600',
                            flexShrink: 1,
                            textDecorationLine: status === 'done' ? 'line-through' : 'none',
                          },
                        ]}
                      >
                        {note.name}
                      </Text>
                      {note.isFavorites ? <StarGlyph filled color="#f59e0b" size={12} /> : null}
                    </View>
                    {snippet ? (
                      <Text numberOfLines={2} style={[typeScale.caption, { color: p.ink2, marginTop: 2, lineHeight: 16 }]}>
                        {snippet}
                      </Text>
                    ) : null}
                    <View style={styles.metaLine}>
                      {statusMeta ? (
                        <View style={[styles.pillTag, { backgroundColor: statusMeta.bg }]}>
                          <Text style={{ fontSize: 10, fontWeight: '600', color: statusMeta.color }}>{statusMeta.label}</Text>
                        </View>
                      ) : null}
                      {note.folderPath ? (
                        <Text numberOfLines={1} style={[typeScale.caption, { color: p.ink3, maxWidth: 110 }]}>
                          {note.folderPath}
                        </Text>
                      ) : null}
                      <Text style={[typeScale.caption, { color: p.ink3 }]}>
                        {formatKbDate(note.updatedAt ?? note.mtimeMs)}
                      </Text>
                    </View>
                  </View>
                </Pressable>
              )
            }}
          />
        )}
      </View>
    )
  }

  return (
    <View style={{ flex: 1, backgroundColor: canvas }}>
      {isSplit ? (
        <View style={styles.splitContainer}>
          {!sidebarCollapsed ? renderTreeSidebar() : null}
          <View style={[styles.splitDetailPane, { paddingRight: insets.right }]}>{renderNotePane(true)}</View>
        </View>
      ) : (
        <>
      {/* Top Search + New button */}
      <View style={styles.topRow}>
        <View style={[styles.searchBox, { backgroundColor: p.card, borderColor: p.line }]}>
          <SearchIcon size={15} color={p.ink3} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="搜索标题或正文…"
            placeholderTextColor={p.ink3}
            style={[styles.searchInput, { color: p.ink }]}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
          />
          {searching ? <ActivityIndicator size="small" color={accent} /> : null}
          {query !== '' && !searching ? (
            <Pressable onPress={() => setQuery('')} hitSlop={8}>
              <CloseIcon size={15} color={p.ink3} />
            </Pressable>
          ) : null}
        </View>
        <Pressable
          onPress={() => setAddSheetOpen(true)}
          accessibilityLabel="新建"
          style={({ pressed }) => [styles.addBtn, { backgroundColor: accent, opacity: pressed ? 0.85 : 1 }]}
        >
          <PlusIcon size={18} color="#fff" />
        </Pressable>
      </View>

      {/* Mode tabs (hidden while searching) */}
      {searchHits === null ? (
        <View style={styles.chipBarWrap}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.modeRow}
            style={styles.horizontalStrip}
          >
            {([
              { id: 'all', label: `全部 (${notes.length})` },
              { id: 'tasks', label: `任务 (${taskCounts.all})` },
              { id: 'favorites', label: `收藏 (${favCount})` },
              { id: 'trash', label: '回收站' },
            ] as Array<{ id: ViewMode; label: string }>).map(tab => {
              const active = mode === tab.id
              return (
                <Pressable
                  key={tab.id}
                  onPress={() => setMode(tab.id)}
                  style={[
                    styles.modeChip,
                    {
                      backgroundColor: active ? accent : p.card,
                      borderColor: active ? accent : p.line,
                    },
                  ]}
                >
                  <Text
                    style={[
                      typeScale.caption,
                      { color: active ? '#fff' : p.ink2, fontWeight: active ? '700' : '500', includeFontPadding: false },
                    ]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              )
            })}
          </ScrollView>
        </View>
      ) : (
        <View style={styles.searchMeta}>
          <Text style={[typeScale.caption, { color: p.ink3 }]}>
            全文检索「{query.trim()}」· 命中 {searchHits.length} 篇
          </Text>
        </View>
      )}

      {/* Sub-bar: Breadcrumbs in All mode / Task status filter in Tasks mode / Empty trash button */}
      {searchHits === null && mode === 'all' && folderPath !== '' ? (
        <View style={styles.chipBarWrap}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.crumbsRow}
            style={styles.horizontalStrip}
          >
            <Pressable
              onPress={() => setFolderPath('')}
              style={[styles.crumbChip, { backgroundColor: p.card, borderColor: p.line }]}
            >
              <Text style={[typeScale.caption, { color: p.ink2, includeFontPadding: false }]}>根目录</Text>
            </Pressable>
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1
              return (
                <View key={crumb.path} style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={{ color: p.ink3, marginHorizontal: 4 }}>/</Text>
                  <Pressable
                    onPress={() => setFolderPath(crumb.path)}
                    style={[
                      styles.crumbChip,
                      {
                        backgroundColor: isLast ? `${accent}1A` : p.card,
                        borderColor: isLast ? accent : p.line,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        typeScale.caption,
                        { color: isLast ? accent : p.ink2, fontWeight: isLast ? '600' : '400', includeFontPadding: false },
                      ]}
                    >
                      {crumb.name}
                    </Text>
                  </Pressable>
                </View>
              )
            })}
          </ScrollView>
        </View>
      ) : null}

      {searchHits === null && mode === 'tasks' ? (
        <View style={styles.chipBarWrap}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.crumbsRow}
            style={styles.horizontalStrip}
          >
            {([
              { id: 'all', label: `全部 ${taskCounts.all}` },
              { id: 'todo', label: `待办 ${taskCounts.todo}` },
              { id: 'doing', label: `进行中 ${taskCounts.doing}` },
              { id: 'done', label: `已完成 ${taskCounts.done}` },
            ] as Array<{ id: TaskFilter; label: string }>).map(f => {
              const active = taskFilter === f.id
              return (
                <Pressable
                  key={f.id}
                  onPress={() => setTaskFilter(f.id)}
                  style={[
                    styles.crumbChip,
                    {
                      marginRight: 7,
                      backgroundColor: active ? `${accent}1A` : p.card,
                      borderColor: active ? accent : p.line,
                    },
                  ]}
                >
                  <Text
                    style={[
                      typeScale.caption,
                      { color: active ? accent : p.ink2, fontWeight: active ? '600' : '400', includeFontPadding: false },
                    ]}
                  >
                    {f.label}
                  </Text>
                </Pressable>
              )
            })}
          </ScrollView>
        </View>
      ) : null}

      {searchHits === null && mode === 'trash' && trash.length > 0 ? (
        <View style={styles.trashBar}>
          <Text style={[typeScale.caption, { color: p.ink3 }]}>共 {trash.length} 篇已删除笔记</Text>
          <Pressable
            onPress={() => {
              Alert.alert('清空回收站', `确定永久删除全部 ${trash.length} 篇笔记吗？此操作无法撤销。`, [
                { text: '取消', style: 'cancel' },
                {
                  text: '清空',
                  style: 'destructive',
                  onPress: () => {
                    void (async () => {
                      setBusyLabel('正在清空回收站…')
                      try {
                        await rpc('trash/empty')
                        setTrash([])
                      } catch (err) {
                        Alert.alert('清空失败', err instanceof Error ? err.message : String(err))
                      } finally {
                        if (mountedRef.current) setBusyLabel(null)
                      }
                    })()
                  },
                },
              ])
            }}
          >
            <Text style={[typeScale.caption, { color: p.danger, fontWeight: '600' }]}>清空回收站</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Error banner */}
      {error ? (
        <Pressable onPress={() => void loadTree(true)} style={[styles.errorBanner, { backgroundColor: `${p.danger}16`, borderColor: `${p.danger}44` }]}>
          <Text style={[typeScale.caption, { color: p.danger, flex: 1 }]}>连接知识库失败：{error}</Text>
          <Text style={[typeScale.caption, { color: p.danger, fontWeight: '700' }]}>重试</Text>
        </Pressable>
      ) : null}

      {/* Main list */}
      {(loading && notes.length === 0 && folders.length === 0) || (mode === 'trash' && trashLoading && trash.length === 0) ? (
        <View style={styles.center}>
          <ActivityIndicator color={accent} />
          <Text style={[typeScale.caption, { color: p.ink3, marginTop: 10 }]}>正在同步家里知识库…</Text>
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item, idx) =>
            item.kind === 'folder' ? `f:${item.folder.path}` : item.kind === 'note' ? `n:${item.note.path}` : `t:${item.entry.path}:${idx}`
          }
          contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 4, paddingBottom: Math.max(insets.bottom, 16) + 24 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true)
                if (mode === 'trash') void loadTrash().finally(() => setRefreshing(false))
                else void loadTree(false, true)
              }}
              tintColor={accent}
            />
          }
          ListEmptyComponent={
            <View style={styles.center}>
              <Text style={[typeScale.settingsRow, { color: p.ink3 }]}>
                {searchHits !== null
                  ? '没有搜到匹配的笔记'
                  : mode === 'trash'
                    ? '回收站是空的'
                    : mode === 'favorites'
                      ? '还没有收藏的笔记'
                      : mode === 'tasks'
                        ? '当前筛选下没有任务'
                        : '当前文件夹还没有内容'}
              </Text>
              {searchHits === null && mode !== 'trash' ? (
                <Pressable
                  onPress={() => promptCreateNote(mode === 'tasks')}
                  style={[styles.emptyBtn, { backgroundColor: `${accent}1A`, borderColor: `${accent}55` }]}
                >
                  <Text style={[typeScale.caption, { color: accent, fontWeight: '600' }]}>
                    {mode === 'tasks' ? '+ 新建一条任务' : '+ 新建一篇笔记'}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          }
          renderItem={({ item }) => {
            if (item.kind === 'folder') {
              const { folder, totalNotes } = item
              return (
                <Pressable
                  onPress={() => setFolderPath(folder.path)}
                  onLongPress={() => setActionItem({ kind: 'folder', folder })}
                  style={({ pressed }) => [
                    styles.rowCard,
                    { backgroundColor: p.card, borderColor: p.line, opacity: pressed ? 0.85 : 1 },
                  ]}
                >
                  <View style={[styles.iconBadge, { backgroundColor: `${accent}16` }]}>
                    {renderFolderIcon(folder.icon, iconSvgs, accent)}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={1} style={[typeScale.settingsRow, { color: p.ink, fontWeight: '600' }]}>
                      {folder.name}
                    </Text>
                    <Text style={[typeScale.caption, { color: p.ink3, marginTop: 2 }]}>
                      {totalNotes} 篇笔记
                    </Text>
                  </View>
                  <Pressable onPress={() => setActionItem({ kind: 'folder', folder })} hitSlop={8} style={styles.moreBtn}>
                    <DotsIcon size={17} color={p.ink3} />
                  </Pressable>
                  <ChevronRightIcon size={16} color={p.ink3} />
                </Pressable>
              )
            }

            if (item.kind === 'trash') {
              const { entry } = item
              return (
                <View style={[styles.rowCard, { backgroundColor: p.card, borderColor: p.line }]}>
                  <View style={[styles.iconBadge, { backgroundColor: p.hover }]}>
                    <TrashGlyph color={p.ink3} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={1} style={[typeScale.settingsRow, { color: p.ink, fontWeight: '500' }]}>
                      {entry.name}
                    </Text>
                    <Text numberOfLines={1} style={[typeScale.caption, { color: p.ink3, marginTop: 2 }]}>
                      {entry.folderPath ? `原位置：${entry.folderPath}` : '原位置：根目录'}
                      {entry.deletedAt ? ` · ${formatKbDate(entry.deletedAt)}` : ''}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => {
                      void (async () => {
                        setBusyLabel('正在恢复…')
                        try {
                          await rpc('trash/restore', { path: entry.path })
                          await Promise.all([loadTrash(), loadTree(false)])
                        } catch (err) {
                          Alert.alert('恢复失败', err instanceof Error ? err.message : String(err))
                        } finally {
                          if (mountedRef.current) setBusyLabel(null)
                        }
                      })()
                    }}
                    style={[styles.trashActionBtn, { backgroundColor: `${accent}18` }]}
                  >
                    <Text style={[typeScale.caption, { color: accent, fontWeight: '600' }]}>恢复</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      Alert.alert('彻底删除', `确定永久删除「${entry.name}」吗？`, [
                        { text: '取消', style: 'cancel' },
                        {
                          text: '彻底删除',
                          style: 'destructive',
                          onPress: () => {
                            void (async () => {
                              setBusyLabel('正在彻底删除…')
                              try {
                                await rpc('trash/purge', { path: entry.path })
                                await loadTrash()
                              } catch (err) {
                                Alert.alert('删除失败', err instanceof Error ? err.message : String(err))
                              } finally {
                                if (mountedRef.current) setBusyLabel(null)
                              }
                            })()
                          },
                        },
                      ])
                    }}
                    style={[styles.trashActionBtn, { backgroundColor: `${p.danger}16`, marginLeft: 6 }]}
                  >
                    <Text style={[typeScale.caption, { color: p.danger, fontWeight: '600' }]}>清除</Text>
                  </Pressable>
                </View>
              )
            }

            const { note, snippet } = item
            const status = note.isTask ? normalizeTaskStatus(note.taskStatus) : null
            const statusMeta = status ? TASK_STATUS_META[status] : null
            return (
              <Pressable
                onPress={() => void openNote(note.path, false)}
                onLongPress={() => setActionItem({ kind: 'note', note })}
                style={({ pressed }) => [
                  styles.rowCard,
                  { backgroundColor: p.card, borderColor: p.line, opacity: pressed ? 0.85 : 1 },
                ]}
              >
                {note.isTask && status ? (
                  <TaskBox status={status} onPress={() => void cycleTaskStatus(note.path, status)} />
                ) : (
                  <View style={[styles.iconBadge, { backgroundColor: p.hover }]}>
                    <NoteGlyph color={p.ink2} />
                  </View>
                )}

                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <Text
                      numberOfLines={1}
                      style={[
                        typeScale.settingsRow,
                        {
                          color: status === 'done' ? p.ink3 : p.ink,
                          fontWeight: '600',
                          flexShrink: 1,
                          textDecorationLine: status === 'done' ? 'line-through' : 'none',
                        },
                      ]}
                    >
                      {note.name}
                    </Text>
                    {note.isFavorites ? <StarGlyph filled color="#f59e0b" size={13} /> : null}
                  </View>

                  {snippet ? (
                    <Text numberOfLines={2} style={[typeScale.caption, { color: p.ink2, marginTop: 3, lineHeight: 17 }]}>
                      {snippet}
                    </Text>
                  ) : null}

                  <View style={styles.metaLine}>
                    {statusMeta ? (
                      <View style={[styles.pillTag, { backgroundColor: statusMeta.bg }]}>
                        <Text style={{ fontSize: 10.5, fontWeight: '600', color: statusMeta.color }}>{statusMeta.label}</Text>
                      </View>
                    ) : null}
                    {(searchHits !== null || mode !== 'all') && note.folderPath ? (
                      <Text numberOfLines={1} style={[typeScale.caption, { color: p.ink3, maxWidth: 140 }]}>
                        {note.folderPath}
                      </Text>
                    ) : null}
                    {note.tags.slice(0, 2).map(tag => (
                      <View key={tag} style={[styles.pillTag, { backgroundColor: `${accent}14` }]}>
                        <Text style={{ fontSize: 10.5, color: accent }}>#{tag}</Text>
                      </View>
                    ))}
                    <Text style={[typeScale.caption, { color: p.ink3 }]}>
                      {formatKbDate(note.updatedAt ?? note.mtimeMs)}
                    </Text>
                  </View>
                </View>

                <Pressable onPress={() => setActionItem({ kind: 'note', note })} hitSlop={8} style={styles.moreBtn}>
                  <DotsIcon size={17} color={p.ink3} />
                </Pressable>
              </Pressable>
            )
          }}
        />
      )}

      {/* Fullscreen Native Note Reader / Editor Modal (portrait / phone only) */}
      <Modal
        visible={!isSplit && openNotePath !== null}
        animationType="slide"
        onRequestClose={closeNoteModal}
        statusBarTranslucent
      >
        <GestureHandlerRootView style={{ flex: 1, backgroundColor: p.main }}>
          {renderNotePane(false)}
          {renderNoteMenuModal()}
        </GestureHandlerRootView>
      </Modal>
        </>
      )}

      {isSplit ? renderNoteMenuModal() : null}

      {/* Add (+) action sheet */}
      <Modal visible={addSheetOpen} transparent animationType="fade" onRequestClose={() => setAddSheetOpen(false)}>
        <Pressable style={styles.scrim} onPress={() => setAddSheetOpen(false)}>
          <View style={[styles.sheet, { backgroundColor: p.card, borderColor: p.line, marginBottom: Math.max(insets.bottom, 12) }]}>
            <Pressable onPress={() => promptCreateNote(false)} style={styles.sheetRow}>
              <Text style={[typeScale.settingsRow, { color: p.ink, fontWeight: '600' }]}>新建笔记</Text>
              <Text style={[typeScale.caption, { color: p.ink3, marginTop: 2 }]}>
                保存到 {!isSplit && mode === 'all' && folderPath ? folderPath : '根目录'}
              </Text>
            </Pressable>
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
            <Pressable onPress={() => promptCreateNote(true)} style={styles.sheetRow}>
              <Text style={[typeScale.settingsRow, { color: p.ink, fontWeight: '600' }]}>新建任务</Text>
              <Text style={[typeScale.caption, { color: p.ink3, marginTop: 2 }]}>带待办 / 进行中 / 已完成状态</Text>
            </Pressable>
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
            <Pressable onPress={() => promptCreateFolder()} style={styles.sheetRow}>
              <Text style={[typeScale.settingsRow, { color: p.ink, fontWeight: '600' }]}>新建文件夹</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      {/* Row action sheet (note / folder) */}
      <Modal visible={actionItem !== null} transparent animationType="fade" onRequestClose={() => setActionItem(null)}>
        <Pressable style={styles.scrim} onPress={() => setActionItem(null)}>
          <View style={[styles.sheet, { backgroundColor: p.card, borderColor: p.line, marginBottom: Math.max(insets.bottom, 12) }]}>
            {actionItem?.kind === 'note' ? (
              <>
                <View style={[styles.sheetRow, { paddingBottom: 10 }]}>
                  <Text numberOfLines={1} style={[typeScale.caption, { color: p.ink3 }]}>{actionItem.note.name}</Text>
                </View>
                <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
                <Pressable
                  onPress={() => {
                    const n = actionItem.note
                    setActionItem(null)
                    void toggleNoteFavorite(n.path, n.isFavorites, n.mtimeMs)
                  }}
                  style={styles.sheetRow}
                >
                  <Text style={[typeScale.settingsRow, { color: p.ink }]}>
                    {actionItem.note.isFavorites ? '取消收藏' : '加入收藏'}
                  </Text>
                </Pressable>
                <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
                <Pressable
                  onPress={() => {
                    const n = actionItem.note
                    setActionItem(null)
                    void toggleNoteKind(n.path, n.isTask)
                  }}
                  style={styles.sheetRow}
                >
                  <Text style={[typeScale.settingsRow, { color: p.ink }]}>
                    {actionItem.note.isTask ? '转为普通笔记' : '转为任务笔记'}
                  </Text>
                </Pressable>
                <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
                <Pressable
                  onPress={() => {
                    const n = actionItem.note
                    setActionItem(null)
                    promptRenameNote(n.path, n.name)
                  }}
                  style={styles.sheetRow}
                >
                  <Text style={[typeScale.settingsRow, { color: p.ink }]}>重命名</Text>
                </Pressable>
                <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
                <Pressable
                  onPress={() => {
                    const n = actionItem.note
                    setActionItem(null)
                    setMoveTarget({ kind: 'note', path: n.path, name: n.name, currentFolder: n.folderPath })
                  }}
                  style={styles.sheetRow}
                >
                  <Text style={[typeScale.settingsRow, { color: p.ink }]}>移动到文件夹</Text>
                </Pressable>
                <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
                <Pressable
                  onPress={() => {
                    const n = actionItem.note
                    setActionItem(null)
                    deleteNoteToTrash(n.path, n.name)
                  }}
                  style={styles.sheetRow}
                >
                  <Text style={[typeScale.settingsRow, { color: p.danger }]}>移入回收站</Text>
                </Pressable>
              </>
            ) : actionItem?.kind === 'folder' ? (
              <>
                <View style={[styles.sheetRow, { paddingBottom: 10 }]}>
                  <Text numberOfLines={1} style={[typeScale.caption, { color: p.ink3 }]}>文件夹：{actionItem.folder.name}</Text>
                </View>
                <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
                <Pressable
                  onPress={() => {
                    const f = actionItem.folder
                    setActionItem(null)
                    promptCreateNote(false, f.path)
                  }}
                  style={styles.sheetRow}
                >
                  <Text style={[typeScale.settingsRow, { color: p.ink }]}>在此新建笔记</Text>
                </Pressable>
                <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
                <Pressable
                  onPress={() => {
                    const f = actionItem.folder
                    setActionItem(null)
                    promptCreateFolder(f.path)
                  }}
                  style={styles.sheetRow}
                >
                  <Text style={[typeScale.settingsRow, { color: p.ink }]}>在此新建子文件夹</Text>
                </Pressable>
                <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
                <Pressable
                  onPress={() => {
                    const f = actionItem.folder
                    setActionItem(null)
                    promptRenameFolder(f)
                  }}
                  style={styles.sheetRow}
                >
                  <Text style={[typeScale.settingsRow, { color: p.ink }]}>重命名</Text>
                </Pressable>
                <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
                <Pressable
                  onPress={() => {
                    const f = actionItem.folder
                    setActionItem(null)
                    setMoveTarget({ kind: 'folder', path: f.path, name: f.name, currentParent: f.parentPath })
                  }}
                  style={styles.sheetRow}
                >
                  <Text style={[typeScale.settingsRow, { color: p.ink }]}>移动到其他文件夹</Text>
                </Pressable>
                <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
                <Pressable
                  onPress={() => {
                    const f = actionItem.folder
                    setActionItem(null)
                    deleteFolderWithConfirm(f)
                  }}
                  style={styles.sheetRow}
                >
                  <Text style={[typeScale.settingsRow, { color: p.danger }]}>删除文件夹</Text>
                </Pressable>
              </>
            ) : null}
          </View>
        </Pressable>
      </Modal>

      {/* Move destination folder picker modal */}
      <Modal visible={moveTarget !== null} transparent animationType="fade" onRequestClose={() => setMoveTarget(null)}>
        <Pressable style={styles.dialogBackdrop} onPress={() => setMoveTarget(null)}>
          <Pressable
            onPress={() => {}}
            style={[styles.dialogCard, { backgroundColor: p.card, borderColor: p.line, maxHeight: '72%' }]}
          >
            <Text style={[typeScale.headerTitle, { color: p.ink, fontSize: 16, marginBottom: 4 }]}>
              移动「{moveTarget?.name}」到…
            </Text>
            <Text style={[typeScale.caption, { color: p.ink3, marginBottom: 10 }]}>选择目标文件夹</Text>
            <ScrollView style={{ maxHeight: 320 }}>
              <Pressable
                onPress={() => void executeMove('')}
                style={[styles.moveRow, { borderBottomColor: p.line }]}
              >
                <FolderGlyph color={accent} size={17} />
                <Text style={[typeScale.settingsRow, { color: p.ink, flex: 1 }]}>根目录</Text>
                {(moveTarget?.kind === 'note' ? moveTarget.currentFolder : moveTarget?.currentParent) === '' ? (
                  <Text style={[typeScale.caption, { color: p.ink3 }]}>当前</Text>
                ) : null}
              </Pressable>
              {sortFolders(folders)
                .filter(f => {
                  if (moveTarget?.kind !== 'folder') return true
                  return f.path !== moveTarget.path && !f.path.startsWith(`${moveTarget.path}/`)
                })
                .map(f => {
                  const isCurrent = (moveTarget?.kind === 'note' ? moveTarget.currentFolder : moveTarget?.currentParent) === f.path
                  return (
                    <Pressable
                      key={f.path}
                      onPress={() => void executeMove(f.path)}
                      style={[styles.moveRow, { borderBottomColor: p.line }]}
                    >
                      <FolderGlyph color={accent} size={17} />
                      <Text numberOfLines={1} style={[typeScale.settingsRow, { color: p.ink, flex: 1 }]}>
                        {f.path}
                      </Text>
                      {isCurrent ? <Text style={[typeScale.caption, { color: p.ink3 }]}>当前</Text> : null}
                    </Pressable>
                  )
                })}
            </ScrollView>
            <Pressable onPress={() => setMoveTarget(null)} style={{ alignSelf: 'flex-end', marginTop: 12, padding: 6 }}>
              <Text style={[typeScale.settingsRow, { color: p.ink3 }]}>取消</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Text input dialog (create / rename) */}
      <Modal visible={promptDialog !== null} transparent animationType="fade" onRequestClose={() => setPromptDialog(null)}>
        <Pressable style={styles.dialogBackdrop} onPress={() => !promptBusy && setPromptDialog(null)}>
          <Pressable
            onPress={() => {}}
            style={[styles.dialogCard, { backgroundColor: p.card, borderColor: p.line }]}
          >
            <Text style={[typeScale.headerTitle, { color: p.ink, fontSize: 16, marginBottom: 12 }]}>
              {promptDialog?.title}
            </Text>
            <TextInput
              value={promptValue}
              onChangeText={setPromptValue}
              placeholder={promptDialog?.placeholder}
              placeholderTextColor={p.ink3}
              autoFocus
              style={[styles.dialogInput, { color: p.ink, borderColor: p.line, backgroundColor: p.main }]}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 14 }}>
              <Pressable disabled={promptBusy} onPress={() => setPromptDialog(null)} style={{ paddingHorizontal: 12, paddingVertical: 8 }}>
                <Text style={[typeScale.settingsRow, { color: p.ink3 }]}>取消</Text>
              </Pressable>
              <Pressable
                disabled={promptBusy}
                onPress={() => {
                  if (!promptDialog) return
                  const check = validateKbName(promptValue, promptDialog.kind)
                  if (!check.ok) {
                    Alert.alert('名称不合法', check.error)
                    return
                  }
                  setPromptBusy(true)
                  void promptDialog
                    .onSubmit(check.value)
                    .then(() => {
                      if (mountedRef.current) setPromptDialog(null)
                    })
                    .catch(err => {
                      Alert.alert('操作失败', err instanceof Error ? err.message : String(err))
                    })
                    .finally(() => {
                      if (mountedRef.current) setPromptBusy(false)
                    })
                }}
                style={[styles.confirmBtn, { backgroundColor: accent, opacity: promptBusy ? 0.6 : 1 }]}
              >
                <Text style={[typeScale.settingsRow, { color: '#fff', fontWeight: '600' }]}>
                  {promptBusy ? '处理中…' : promptDialog?.confirmLabel}
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Busy overlay */}
      {busyLabel ? (
        <View style={styles.busyOverlay}>
          <View style={[styles.busyCard, { backgroundColor: p.card, borderColor: p.line }]}>
            <ActivityIndicator color={accent} />
            <Text style={[typeScale.caption, { color: p.ink, marginTop: 10 }]}>{busyLabel}</Text>
          </View>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 8 },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, fontSize: 14.5, paddingVertical: 0 },
  addBtn: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  chipBarWrap: { flexShrink: 0, marginBottom: 8 },
  horizontalStrip: { flexGrow: 0, flexShrink: 0 },
  modeRow: { paddingHorizontal: 14, alignItems: 'center', gap: 8 },
  modeChip: {
    minHeight: 32,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchMeta: { paddingHorizontal: 16, paddingBottom: 8 },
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
  trashBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 8 },
  errorBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 14, marginBottom: 8, padding: 11, borderRadius: 11, borderWidth: StyleSheet.hairlineWidth },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 36 },
  emptyBtn: { marginTop: 14, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 8,
  },
  iconBadge: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  taskBox: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1.8,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 7,
  },
  metaLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  pillTag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  moreBtn: { width: 30, height: 34, alignItems: 'center', justifyContent: 'center' },
  trashActionBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  readerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerIconBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  primaryChipBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 },
  readerMetaCard: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingRight: 10, paddingLeft: 2, paddingVertical: 4, borderRadius: 999 },
  titleEditWrap: { paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  titleEditInput: { fontSize: 18, fontWeight: '700', paddingVertical: 4 },
  bodyEditor: { flex: 1, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 24, fontSize: 14.5, lineHeight: 22 },
  toolbar: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  toolBtn: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.34)', justifyContent: 'flex-end' },
  sheet: { marginHorizontal: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  sheetRow: { paddingVertical: 15, paddingHorizontal: 18 },
  dialogBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.42)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  dialogCard: { width: '100%', maxWidth: 360, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 18 },
  dialogInput: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, fontSize: 15 },
  confirmBtn: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 10 },
  moveRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  busyOverlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.28)', alignItems: 'center', justifyContent: 'center' },
  busyCard: { paddingHorizontal: 24, paddingVertical: 20, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', minWidth: 160 },
  // Tablet landscape split-view & tree styles
  splitContainer: { flex: 1, flexDirection: 'row' },
  sidebarPane: { borderRightWidth: StyleSheet.hairlineWidth, flexShrink: 0 },
  splitDetailPane: { flex: 1, minWidth: 0 },
  sidebarToggleBtn: { borderRadius: 8 },
  sidebarTopRow: { paddingHorizontal: 10, paddingTop: 10, paddingBottom: 6, gap: 8 },
  sidebarSearchBox: { height: 36, borderRadius: 10, paddingHorizontal: 10, gap: 6 },
  sidebarAddBtn: { width: 36, height: 36, borderRadius: 10 },
  sidebarModeChip: { minHeight: 28, paddingHorizontal: 10, paddingVertical: 4 },
  treeRow: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 38,
    paddingVertical: 6,
    paddingRight: 4,
    borderRadius: 9,
    marginBottom: 2,
  },
  treeActiveBar: {
    position: 'absolute',
    left: 0,
    top: 7,
    bottom: 7,
    width: 3,
    borderRadius: 2,
  },
  treeChevronWrap: {
    width: 18,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 2,
  },
  treeIconWrap: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
  },
  treeFolderLabel: { flex: 1, fontSize: 13.5, fontWeight: '600', minWidth: 0 },
  treeNoteLabel: { flex: 1, fontSize: 13.5, minWidth: 0 },
  treeCountText: { fontSize: 11.5, marginLeft: 6, marginRight: 2, fontVariant: ['tabular-nums'] },
  treeMoreBtn: { width: 26, height: 28, alignItems: 'center', justifyContent: 'center' },
  sidebarCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 6,
  },
  splitEmptyPane: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 36,
  },
  splitEmptyBadge: {
    width: 64,
    height: 64,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  splitReaderInner: {
    width: '100%',
    maxWidth: 820,
    alignSelf: 'center',
  },
})
