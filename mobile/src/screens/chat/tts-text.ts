const DEFAULT_MAX_CHARS = 1800
const TRUNCATE_SUFFIX = '，后面还有，先播到这里。'

function stripMarkdownTables(input: string): string {
  const lines = input.split(/\r?\n/)
  const kept: string[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const next = lines[i + 1] ?? ''
    const isTableStart =
      line.includes('|') &&
      /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(next)
    if (isTableStart) {
      i += 2
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        i += 1
      }
      continue
    }
    kept.push(line)
    i += 1
  }
  return kept.join('\n')
}

/**
 * Clean a Markdown chat reply into natural spoken text for CosyVoice TTS:
 * - Drops fenced code blocks, Markdown tables, images, HTML tags, and bare URLs
 * - Keeps inline code text and Markdown link labels
 * - Preserves natural pauses at paragraph / list boundaries
 * - Truncates gracefully at a sentence boundary when exceeding maxChars
 */
export function cleanTextForTts(raw: string, maxChars = DEFAULT_MAX_CHARS): string {
  if (typeof raw !== 'string' || raw.trim() === '') return ''

  let text = raw
    // Fenced code blocks (``` or ~~~)
    .replace(/```[\s\S]*?```/g, '\n')
    .replace(/~~~[\s\S]*?~~~/g, '\n')
    // Unclosed trailing code fence (e.g. truncated message)
    .replace(/```[\s\S]*$/g, '\n')
    // HTML style/script blocks and tags
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')

  text = stripMarkdownTables(text)

  text = text
    // Images: ![alt](url) -> drop
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    // Links: [label](url) -> keep label
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    // Reference-style link definitions: [id]: https://...
    .replace(/^\s*\[[^\]]+\]:\s*\S+.*$/gm, '')
    // Bare URLs
    .replace(/https?:\/\/\S+/g, '')
    // Zero-width chars
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    // Headings, blockquotes, horizontal rules, list markers
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    // Inline markdown emphasis & backticks (keep inner text)
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*_~#>|]+/g, ' ')

  // Turn line breaks into natural spoken pauses when a line lacks trailing punctuation
  const lines = text
    .split(/\r?\n/)
    .map(l => l.replace(/\s+/g, ' ').trim())
    .filter(l => l !== '')

  if (lines.length === 0) return ''

  let joined = ''
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (i > 0) {
      const prevEnd = joined[joined.length - 1] ?? ''
      if (!'。！？；，、：.!?;,:'.includes(prevEnd)) {
        joined += '。'
      } else {
        joined += ' '
      }
    }
    joined += line
  }

  joined = joined.replace(/\s+/g, ' ').trim()
  const chars = [...joined]
  if (chars.length <= maxChars) return joined

  // Truncate cleanly near a sentence break if possible
  const head = chars.slice(0, maxChars).join('')
  const breakIdx = Math.max(
    head.lastIndexOf('。'),
    head.lastIndexOf('！'),
    head.lastIndexOf('？'),
    head.lastIndexOf('；'),
    head.lastIndexOf('. '),
  )
  const cut = breakIdx >= Math.floor(head.length * 0.7) ? head.slice(0, breakIdx + 1) : head
  return cut.replace(/[，、：,\s]+$/, '') + TRUNCATE_SUFFIX
}

export function ttsPreviewOf(spokenText: string, maxLen = 28): string {
  const clean = spokenText.replace(/\s+/g, ' ').trim()
  const chars = [...clean]
  if (chars.length <= maxLen) return clean
  return chars.slice(0, maxLen).join('') + '…'
}
