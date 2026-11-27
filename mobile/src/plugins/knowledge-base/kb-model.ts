export type TaskStatus = 'todo' | 'doing' | 'done'

export interface KbFolder {
  path: string
  name: string
  id: number | null
  icon: string | null
  orderIndex: number
  parentPath: string
  noteCount: number
}

export interface KbNoteSummary {
  path: string
  folderPath: string
  mtimeMs: number
  size: number
  id: number | null
  name: string
  description: string | null
  tags: string[]
  folderId: number | null
  isFavorites: boolean
  isDeleted: boolean
  isTask: boolean
  orderIndex: number | null
  taskStatus: TaskStatus | null
  taskPriority: string | null
  taskDue: string | null
  createdAt: number | null
  updatedAt: number | null
}

export interface KbSearchHit extends KbNoteSummary {
  score: number
  snippet: string
}

export interface KbTreeResponse {
  vaultRoot: string
  folders: KbFolder[]
  notes: KbNoteSummary[]
  errors: Array<{ path: string; message: string }>
  scannedAt: number
}

export interface KbNoteDetail {
  path: string
  mtimeMs: number
  meta: {
    id: number | null
    name: string
    description: string | null
    tags: string[]
    folderId: number | null
    isFavorites: boolean
    isDeleted: boolean
    isTask: boolean
    orderIndex: number | null
    taskStatus: TaskStatus | null
    taskPriority: string | null
    taskDue: string | null
    createdAt: number | null
    updatedAt: number | null
  }
  fields: Record<string, unknown>
  body: string
}

export interface KbTrashEntry {
  path: string
  name: string
  folderId: number | null
  folderPath: string | null
  deletedAt: number | null
  size: number
}

export const TASK_STATUS_META: Record<TaskStatus, { label: string; color: string; bg: string; next: TaskStatus }> = {
  todo: { label: '待办', color: '#64748b', bg: 'rgba(100,116,139,0.14)', next: 'doing' },
  doing: { label: '进行中', color: '#f59e0b', bg: 'rgba(245,158,11,0.16)', next: 'done' },
  done: { label: '已完成', color: '#10b981', bg: 'rgba(16,185,129,0.16)', next: 'todo' },
}

export function normalizeTaskStatus(value: string | null | undefined): TaskStatus {
  if (value === 'doing' || value === 'done' || value === 'todo') return value
  return 'todo'
}

export function sortFolders(folders: KbFolder[]): KbFolder[] {
  return [...folders].sort((a, b) => {
    const oa = typeof a.orderIndex === 'number' ? a.orderIndex : 0
    const ob = typeof b.orderIndex === 'number' ? b.orderIndex : 0
    if (oa !== ob) return oa - ob
    return a.name.localeCompare(b.name, 'zh-Hans-CN')
  })
}

export function sortNotes(notes: KbNoteSummary[]): KbNoteSummary[] {
  return [...notes].sort((a, b) => {
    const hasA = typeof a.orderIndex === 'number'
    const hasB = typeof b.orderIndex === 'number'
    if (hasA && hasB && a.orderIndex !== b.orderIndex) {
      return (a.orderIndex as number) - (b.orderIndex as number)
    }
    const ta = a.updatedAt ?? a.mtimeMs ?? 0
    const tb = b.updatedAt ?? b.mtimeMs ?? 0
    if (ta !== tb) return tb - ta
    return a.name.localeCompare(b.name, 'zh-Hans-CN')
  })
}

/** Count notes in each folder including all descendant subfolders. */
export function buildRecursiveFolderCounts(
  folders: KbFolder[],
  notes: KbNoteSummary[],
): Map<string, number> {
  const counts = new Map<string, number>()
  for (const f of folders) counts.set(f.path, 0)
  for (const note of notes) {
    if (note.isDeleted) continue
    let cur = note.folderPath
    while (cur) {
      counts.set(cur, (counts.get(cur) ?? 0) + 1)
      const slash = cur.lastIndexOf('/')
      cur = slash === -1 ? '' : cur.slice(0, slash)
    }
  }
  return counts
}

const MASSCODE_ASSET_RE = /masscode:\/\/notes-asset\/([A-Za-z0-9._-]+)/g

/** Extract unique vault asset filenames referenced in Markdown body (`masscode://notes-asset/<name>`). */
export function extractMasscodeAssetNames(markdown: string): string[] {
  if (!markdown || !markdown.includes('masscode://notes-asset/')) return []
  const seen = new Set<string>()
  const out: string[] = []
  let match: RegExpExecArray | null
  MASSCODE_ASSET_RE.lastIndex = 0
  while ((match = MASSCODE_ASSET_RE.exec(markdown)) !== null) {
    const name = match[1]
    if (name && !seen.has(name)) {
      seen.add(name)
      out.push(name)
    }
  }
  return out
}

/** Replace `masscode://notes-asset/<name>` URLs with resolved data URIs for native Markdown rendering. */
export function rewriteMasscodeImages(
  markdown: string,
  assetDataUrls: Record<string, string>,
): string {
  if (!markdown || !markdown.includes('masscode://notes-asset/')) return markdown
  return markdown.replace(MASSCODE_ASSET_RE, (full, name: string) => {
    const resolved = assetDataUrls[name]
    return resolved ? resolved : full
  })
}

/** Client-side mirror of vault.js `cleanName` for instant form validation. */
export function validateKbName(input: string, kind: '笔记' | '文件夹' = '笔记'): { ok: true; value: string } | { ok: false; error: string } {
  let name = String(input ?? '').trim()
  if (kind === '笔记') name = name.replace(/\.md$/iu, '').trim()
  if (name === '') return { ok: false, error: `${kind}名不能为空` }
  if (name === '.' || name === '..') return { ok: false, error: `${kind}名不合法` }
  if (name.startsWith('.')) return { ok: false, error: `${kind}名不能以 . 开头` }
  if (/[/\\]/u.test(name)) return { ok: false, error: `${kind}名不能包含 / 或 \\` }
  if (/[\u0000-\u001f\u007f]/u.test(name)) return { ok: false, error: `${kind}名不能包含控制字符` }
  if (/[. ]$/u.test(name)) return { ok: false, error: `${kind}名不能以空格或 . 结尾` }
  return { ok: true, value: name }
}

export function formatKbDate(ms: number | null | undefined, now = Date.now()): string {
  if (!ms || !Number.isFinite(ms)) return ''
  const diff = now - ms
  if (diff >= 0 && diff < 60_000) return '刚刚'
  if (diff >= 0 && diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  const d = new Date(ms)
  const today = new Date(now)
  const pad = (n: number) => String(n).padStart(2, '0')
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  if (
    d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth() &&
    d.getDate() === today.getDate()
  ) {
    return `今天 ${hm}`
  }
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  if (
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  ) {
    return `昨天 ${hm}`
  }
  if (d.getFullYear() === today.getFullYear()) {
    return `${d.getMonth() + 1}月${d.getDate()}日`
  }
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`
}

export function countReadableChars(markdown: string): number {
  const plain = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~-]/g, '')
    .replace(/\s+/g, '')
  return plain.length
}

export const KB_SPLIT_MIN_WIDTH = 720

/** Tablet split-view activates only in landscape on wide screens (width >= 720 and width > height). */
export function isKbSplitLayout(width: number, height: number): boolean {
  return Number.isFinite(width) && Number.isFinite(height) && width >= KB_SPLIT_MIN_WIDTH && width > height
}

export type KbTreeRow =
  | {
      kind: 'folder'
      folder: KbFolder
      depth: number
      expanded: boolean
      hasChildren: boolean
      totalNotes: number
    }
  | {
      kind: 'note'
      note: KbNoteSummary
      depth: number
    }

/** Return ancestor folder paths from shallowest to deepest (e.g. 'a/b/c' -> ['a', 'a/b', 'a/b/c']). */
export function ancestorFolderPaths(folderPath: string): string[] {
  const clean = folderPath.replace(/^\/+|\/+$/g, '')
  if (!clean) return []
  const parts = clean.split('/').filter(Boolean)
  const out: string[] = []
  for (let i = 0; i < parts.length; i += 1) {
    out.push(parts.slice(0, i + 1).join('/'))
  }
  return out
}

/** Update expanded folder path set after renaming a folder (preserving descendant expansion state). */
export function remapExpandedPathsAfterRename(
  expanded: ReadonlySet<string>,
  oldPath: string,
  newPath: string,
): Set<string> {
  const next = new Set<string>()
  const prefix = `${oldPath}/`
  for (const p of expanded) {
    if (p === oldPath) next.add(newPath)
    else if (p.startsWith(prefix)) next.add(`${newPath}${p.slice(oldPath.length)}`)
    else next.add(p)
  }
  return next
}

/** Remove a deleted folder and its descendants from the expanded folder set. */
export function pruneExpandedPathsAfterDelete(
  expanded: ReadonlySet<string>,
  deletedPath: string,
): Set<string> {
  const next = new Set<string>()
  const prefix = `${deletedPath}/`
  for (const p of expanded) {
    if (p === deletedPath || p.startsWith(prefix)) continue
    next.add(p)
  }
  return next
}

/**
 * Flatten folders and notes into an indented tree list according to `expandedPaths`.
 * Folders appear before notes at each depth level; collapsed folders hide their descendants.
 */
export function flattenKbTree(
  folders: KbFolder[],
  notes: KbNoteSummary[],
  expandedPaths: ReadonlySet<string>,
  recursiveCounts?: Map<string, number>,
): KbTreeRow[] {
  const counts = recursiveCounts ?? buildRecursiveFolderCounts(folders, notes)
  const folderPathSet = new Set(folders.map(f => f.path))

  const foldersByParent = new Map<string, KbFolder[]>()
  for (const f of folders) {
    const parent = f.parentPath && folderPathSet.has(f.parentPath) ? f.parentPath : ''
    const bucket = foldersByParent.get(parent)
    if (bucket) bucket.push(f)
    else foldersByParent.set(parent, [f])
  }

  const notesByFolder = new Map<string, KbNoteSummary[]>()
  for (const n of notes) {
    if (n.isDeleted) continue
    const folder = n.folderPath && folderPathSet.has(n.folderPath) ? n.folderPath : ''
    const bucket = notesByFolder.get(folder)
    if (bucket) bucket.push(n)
    else notesByFolder.set(folder, [n])
  }

  const out: KbTreeRow[] = []
  const visited = new Set<string>()

  const walk = (parentPath: string, depth: number) => {
    const childFolders = sortFolders(foldersByParent.get(parentPath) ?? [])
    for (const folder of childFolders) {
      if (visited.has(folder.path)) continue
      visited.add(folder.path)
      const subFolders = foldersByParent.get(folder.path) ?? []
      const directNotes = notesByFolder.get(folder.path) ?? []
      const hasChildren = subFolders.length > 0 || directNotes.length > 0
      const expanded = expandedPaths.has(folder.path)
      out.push({
        kind: 'folder',
        folder,
        depth,
        expanded,
        hasChildren,
        totalNotes: counts.get(folder.path) ?? folder.noteCount,
      })
      if (expanded) {
        walk(folder.path, depth + 1)
      }
    }

    const childNotes = sortNotes(notesByFolder.get(parentPath) ?? [])
    for (const note of childNotes) {
      out.push({ kind: 'note', note, depth })
    }
  }

  walk('', 0)
  return out
}

/** Insert a markdown snippet at cursor position and return next text + caret offset. */
export function insertMarkdownAt(
  source: string,
  start: number,
  end: number,
  prefix: string,
  suffix = '',
  placeholder = '',
): { text: string; cursor: number } {
  const safeStart = Math.max(0, Math.min(source.length, start))
  const safeEnd = Math.max(safeStart, Math.min(source.length, end))
  const selected = source.slice(safeStart, safeEnd)
  const middle = selected || placeholder
  const text = source.slice(0, safeStart) + prefix + middle + suffix + source.slice(safeEnd)
  const cursor = safeStart + prefix.length + middle.length
  return { text, cursor }
}
