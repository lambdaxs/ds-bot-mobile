export interface LyricLine {
  time: number
  text: string
}

/** Parse standard LRC lyrics text into sorted timestamped lines (handles multi-timestamp lines). */
export function parseLrc(raw: string): LyricLine[] {
  if (!raw || typeof raw !== 'string') return []
  const lines: LyricLine[] = []
  const tagRe = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g
  for (const rawLine of raw.split(/\r?\n/)) {
    const times: number[] = []
    let match: RegExpExecArray | null
    tagRe.lastIndex = 0
    while ((match = tagRe.exec(rawLine)) !== null) {
      const min = Number(match[1])
      const sec = Number(match[2])
      const fracRaw = match[3] ?? '0'
      const frac = fracRaw.length === 1
        ? Number(fracRaw) / 10
        : fracRaw.length === 2
          ? Number(fracRaw) / 100
          : Number(fracRaw) / 1000
      if (Number.isFinite(min) && Number.isFinite(sec) && Number.isFinite(frac)) {
        times.push(min * 60 + sec + frac)
      }
    }
    if (times.length === 0) continue
    const text = rawLine.replace(tagRe, '').trim()
    if (text === '') continue
    for (const time of times) {
      lines.push({ time, text })
    }
  }
  lines.sort((a, b) => a.time - b.time)
  return lines
}

/** Find the index of the active lyric line for a given playback time in seconds. */
export function activeLyricIndex(lines: LyricLine[], currentTime: number): number {
  if (lines.length === 0 || !Number.isFinite(currentTime)) return -1
  let lo = 0
  let hi = lines.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].time <= currentTime + 0.2) {
      ans = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return ans
}

export function formatTime(seconds: number | undefined | null): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.floor(seconds)
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}
