import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ancestorFolderPaths,
  buildRecursiveFolderCounts,
  countReadableChars,
  extractMasscodeAssetNames,
  flattenKbTree,
  formatKbDate,
  insertMarkdownAt,
  isKbSplitLayout,
  pruneExpandedPathsAfterDelete,
  remapExpandedPathsAfterRename,
  rewriteMasscodeImages,
  sortFolders,
  sortNotes,
  validateKbName,
  type KbFolder,
  type KbNoteSummary,
} from './kb-model.ts'

function mkFolder(path: string, orderIndex = 0): KbFolder {
  const parts = path.split('/')
  return {
    path,
    name: parts[parts.length - 1],
    id: null,
    icon: null,
    orderIndex,
    parentPath: parts.length > 1 ? parts.slice(0, -1).join('/') : '',
    noteCount: 0,
  }
}

function mkNote(path: string, extra: Partial<KbNoteSummary> = {}): KbNoteSummary {
  const slash = path.lastIndexOf('/')
  return {
    path,
    folderPath: slash === -1 ? '' : path.slice(0, slash),
    mtimeMs: 1000,
    size: 100,
    id: 1,
    name: path.split('/').pop()!.replace(/\.md$/, ''),
    description: null,
    tags: [],
    folderId: null,
    isFavorites: false,
    isDeleted: false,
    isTask: false,
    orderIndex: null,
    taskStatus: null,
    taskPriority: null,
    taskDue: null,
    createdAt: 1000,
    updatedAt: 1000,
    ...extra,
  }
}

test('extractMasscodeAssetNames deduplicates and ignores non-asset URLs', () => {
  const md = [
    '![a](masscode://notes-asset/abc_123.png)',
    '![b](https://example.com/pic.jpg)',
    '![dup](masscode://notes-asset/abc_123.png)',
    '![](masscode://notes-asset/second-9.webp)',
  ].join('\n')
  assert.deepEqual(extractMasscodeAssetNames(md), ['abc_123.png', 'second-9.webp'])
})

test('rewriteMasscodeImages swaps known assets and keeps unresolved intact', () => {
  const md = '![](masscode://notes-asset/a.png)\n![](masscode://notes-asset/missing.png)'
  const out = rewriteMasscodeImages(md, { 'a.png': 'data:image/png;base64,AAAA' })
  assert.equal(out, '![](data:image/png;base64,AAAA)\n![](masscode://notes-asset/missing.png)')
})

test('buildRecursiveFolderCounts sums nested subfolders and skips deleted notes', () => {
  const folders = [mkFolder('work'), mkFolder('work/2026'), mkFolder('personal')]
  const notes = [
    mkNote('work/a.md'),
    mkNote('work/2026/b.md'),
    mkNote('work/2026/c.md'),
    mkNote('work/deleted.md', { isDeleted: true }),
    mkNote('root.md'),
  ]
  const counts = buildRecursiveFolderCounts(folders, notes)
  assert.equal(counts.get('work'), 3)
  assert.equal(counts.get('work/2026'), 2)
  assert.equal(counts.get('personal'), 0)
})

test('sortFolders and sortNotes honor orderIndex then updatedAt/name', () => {
  const folders = sortFolders([mkFolder('b', 2), mkFolder('a', 1), mkFolder('c', 1)])
  assert.deepEqual(folders.map(f => f.name), ['a', 'c', 'b'])

  const notes = sortNotes([
    mkNote('old.md', { updatedAt: 100 }),
    mkNote('new.md', { updatedAt: 500 }),
  ])
  assert.deepEqual(notes.map(n => n.name), ['new', 'old'])
})

test('validateKbName rejects slashes, leading dot, trailing dot/space, and strips .md for notes', () => {
  assert.deepEqual(validateKbName('  周报.md  ', '笔记'), { ok: true, value: '周报' })
  assert.equal(validateKbName('a/b', '笔记').ok, false)
  assert.equal(validateKbName('.hidden', '文件夹').ok, false)
  assert.equal(validateKbName('trailing.', '笔记').ok, false)
  assert.equal(validateKbName('   ', '笔记').ok, false)
})

test('formatKbDate formats relative and calendar dates cleanly', () => {
  const now = new Date(2026, 10, 24, 15, 30, 0).getTime()
  assert.equal(formatKbDate(now - 20_000, now), '刚刚')
  assert.equal(formatKbDate(now - 12 * 60_000, now), '12 分钟前')
  assert.equal(formatKbDate(new Date(2026, 10, 24, 9, 5).getTime(), now), '今天 09:05')
  assert.equal(formatKbDate(new Date(2026, 10, 23, 21, 15).getTime(), now), '昨天 21:15')
  assert.equal(formatKbDate(new Date(2026, 8, 3, 10, 0).getTime(), now), '9月3日')
  assert.equal(formatKbDate(new Date(2025, 0, 9, 10, 0).getTime(), now), '2025/01/09')
})

test('insertMarkdownAt wraps selection or inserts placeholder cleanly', () => {
  const wrapped = insertMarkdownAt('hello world', 6, 11, '**', '**')
  assert.equal(wrapped.text, 'hello **world**')
  assert.equal(wrapped.cursor, 13)

  const inserted = insertMarkdownAt('line1\n', 6, 6, '- [ ] ', '', '待办事项')
  assert.equal(inserted.text, 'line1\n- [ ] 待办事项')
  assert.equal(inserted.cursor, 16)
})

test('countReadableChars strips markdown syntax and whitespace', () => {
  assert.equal(countReadableChars('# 标题\n\n- **正文** ![](masscode://notes-asset/a.png)'), 4)
})

test('isKbSplitLayout activates only in wide landscape', () => {
  // Tablet landscape
  assert.equal(isKbSplitLayout(1180, 820), true)
  assert.equal(isKbSplitLayout(720, 500), true)
  // Tablet portrait (even though width >= 720) -> single column
  assert.equal(isKbSplitLayout(820, 1180), false)
  // Square -> single column
  assert.equal(isKbSplitLayout(800, 800), false)
  // Phone portrait / small phone landscape -> single column
  assert.equal(isKbSplitLayout(390, 844), false)
  assert.equal(isKbSplitLayout(667, 375), false)
})

test('flattenKbTree defaults all collapsed and expands nested folders on demand', () => {
  const folders = [
    mkFolder('work', 1),
    mkFolder('work/2026', 1),
    mkFolder('personal', 2),
  ]
  const notes = [
    mkNote('root.md', { updatedAt: 100 }),
    mkNote('work/plan.md', { updatedAt: 200 }),
    mkNote('work/2026/q4.md', { updatedAt: 300 }),
    mkNote('work/deleted.md', { isDeleted: true }),
  ]

  // All collapsed: only top-level folders + root notes
  const collapsed = flattenKbTree(folders, notes, new Set())
  assert.deepEqual(
    collapsed.map(r => (r.kind === 'folder' ? `f:${r.folder.path}@${r.depth}:${r.expanded}:${r.hasChildren}:${r.totalNotes}` : `n:${r.note.path}@${r.depth}`)),
    [
      'f:work@0:false:true:2',
      'f:personal@0:false:false:0',
      'n:root.md@0',
    ],
  )

  // Expand only 'work': shows 'work/2026' (collapsed) and 'work/plan.md'
  const oneLevel = flattenKbTree(folders, notes, new Set(['work']))
  assert.deepEqual(
    oneLevel.map(r => (r.kind === 'folder' ? `f:${r.folder.path}@${r.depth}` : `n:${r.note.path}@${r.depth}`)),
    [
      'f:work@0',
      'f:work/2026@1',
      'n:work/plan.md@1',
      'f:personal@0',
      'n:root.md@0',
    ],
  )

  // Expand 'work' and 'work/2026': drills down two levels
  const twoLevels = flattenKbTree(folders, notes, new Set(['work', 'work/2026']))
  assert.deepEqual(
    twoLevels.map(r => (r.kind === 'folder' ? `f:${r.folder.path}@${r.depth}` : `n:${r.note.path}@${r.depth}`)),
    [
      'f:work@0',
      'f:work/2026@1',
      'n:work/2026/q4.md@2',
      'n:work/plan.md@1',
      'f:personal@0',
      'n:root.md@0',
    ],
  )
})

test('ancestorFolderPaths, remapExpandedPathsAfterRename, and pruneExpandedPathsAfterDelete maintain tree state', () => {
  assert.deepEqual(ancestorFolderPaths(''), [])
  assert.deepEqual(ancestorFolderPaths('a/b/c'), ['a', 'a/b', 'a/b/c'])

  const renamed = remapExpandedPathsAfterRename(new Set(['work', 'work/2026', 'personal']), 'work', 'job')
  assert.deepEqual(Array.from(renamed).sort(), ['job', 'job/2026', 'personal'])

  const pruned = pruneExpandedPathsAfterDelete(new Set(['work', 'work/2026', 'personal']), 'work')
  assert.deepEqual(Array.from(pruned), ['personal'])
})
