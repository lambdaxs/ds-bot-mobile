import { useSyncExternalStore } from 'react'
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio'
import type { PhoneIdentity, SavedComputer } from '../../store.ts'
import { getMediaToken, mobileMediaSource, mobileProxyFetch, mobileProxyJson } from '../api.ts'
import { parseLrc, type LyricLine } from './lrc.ts'

export interface MusicTrack {
  name: string
  path: string
  stem: string
  title: string
  artist: string
  size?: number
  duration?: number | null
  lyricFile?: string | null
  coverFile?: string | null
  inMeta?: boolean
}

export type MusicPlayMode = 'all' | 'single' | 'shuffle'

export interface MusicState {
  tracks: MusicTrack[]
  currentTrack: MusicTrack | null
  currentIndex: number
  playing: boolean
  buffering: boolean
  currentTime: number
  duration: number
  playMode: MusicPlayMode
  lyrics: LyricLine[]
  lyricsLoading: boolean
  error: string | null
  mediaToken: string | null
  hostDeviceId: string | null
}

const initialState: MusicState = {
  tracks: [],
  currentTrack: null,
  currentIndex: -1,
  playing: false,
  buffering: false,
  currentTime: 0,
  duration: 0,
  playMode: 'all',
  lyrics: [],
  lyricsLoading: false,
  error: null,
  mediaToken: null,
  hostDeviceId: null,
}

let state: MusicState = initialState
const listeners = new Set<() => void>()

let player: AudioPlayer | null = null
let audioModeReady = false
let activeComputer: SavedComputer | null = null
let activeIdentity: PhoneIdentity | null = null
let lastBackfilledName: string | null = null
let playRequestSeq = 0
const lyricCache = new Map<string, LyricLine[]>()

function emit(patch: Partial<MusicState>) {
  state = { ...state, ...patch }
  for (const fn of listeners) fn()
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

function getSnapshot(): MusicState {
  return state
}

export function useMusicState(): MusicState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

async function ensureAudioMode() {
  if (audioModeReady) return
  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
      allowsRecording: false,
      shouldRouteThroughEarpiece: false,
    })
    audioModeReady = true
  } catch { /* best-effort on web/unsupported */ }
}

function ensurePlayer(): AudioPlayer {
  if (player !== null) return player
  const p = createAudioPlayer(null, {
    updateInterval: 250,
    keepAudioSessionActive: true,
    preferredForwardBufferDuration: 20,
  })
  p.addListener('playbackStatusUpdate', (status) => {
    const dur = status.duration > 0 ? status.duration : (state.currentTrack?.duration ?? state.duration)
    emit({
      playing: status.playing,
      buffering: status.isBuffering,
      currentTime: status.currentTime,
      duration: dur > 0 ? dur : 0,
      ...(status.error ? { error: status.error } : {}),
    })

    // Backfill real duration to server meta once if missing
    const cur = state.currentTrack
    if (
      cur &&
      (!cur.duration || cur.duration <= 0) &&
      status.duration > 1 &&
      lastBackfilledName !== cur.name &&
      activeComputer &&
      activeIdentity
    ) {
      lastBackfilledName = cur.name
      const seconds = Math.round(status.duration * 10) / 10
      void mobileProxyFetch(
        activeComputer,
        activeIdentity,
        `/music-api/duration?file=${encodeURIComponent(cur.name)}&seconds=${seconds}`,
        { method: 'POST' },
      ).catch(() => {})
    }

    if (status.didJustFinish) {
      if (state.playMode === 'single') {
        void p.seekTo(0).then(() => p.play()).catch(() => {})
      } else {
        void nextTrack()
      }
    }
  })
  player = p
  return p
}

export function setMusicContext(computer: SavedComputer, identity: PhoneIdentity, tracks?: MusicTrack[]) {
  activeComputer = computer
  activeIdentity = identity
  const patch: Partial<MusicState> = { hostDeviceId: computer.hostDeviceId }
  if (tracks !== undefined) {
    patch.tracks = tracks
    if (state.currentTrack) {
      const idx = tracks.findIndex(t => t.path === state.currentTrack?.path)
      patch.currentIndex = idx
    }
  }
  emit(patch)
}

export async function ensureMusicMediaToken(computer: SavedComputer, identity: PhoneIdentity): Promise<string> {
  activeComputer = computer
  activeIdentity = identity
  const token = await getMediaToken(computer, identity)
  if (state.mediaToken !== token) emit({ mediaToken: token, hostDeviceId: computer.hostDeviceId })
  return token
}

export function coverSourceFor(
  computer: SavedComputer,
  mediaToken: string | null,
  coverFile?: string | null,
): { uri: string; headers: Record<string, string> } | null {
  if (!mediaToken || !coverFile) return null
  return mobileMediaSource(computer, mediaToken, `/music-api/cover?file=${encodeURIComponent(coverFile)}`)
}

async function loadLyricsFor(track: MusicTrack, computer: SavedComputer, identity: PhoneIdentity, seq: number) {
  if (!track.lyricFile) {
    if (seq === playRequestSeq) emit({ lyrics: [], lyricsLoading: false })
    return
  }
  const cacheKey = `${computer.hostDeviceId}:${track.lyricFile}`
  const cached = lyricCache.get(cacheKey)
  if (cached) {
    if (seq === playRequestSeq) emit({ lyrics: cached, lyricsLoading: false })
    return
  }
  if (seq === playRequestSeq) emit({ lyrics: [], lyricsLoading: true })
  try {
    const res = await mobileProxyFetch(
      computer,
      identity,
      `/cloud-drive/api/file?path=${encodeURIComponent(`音乐/歌词/${track.lyricFile}`)}`,
    )
    const text = res.ok ? await res.text() : ''
    const parsed = parseLrc(text)
    lyricCache.set(cacheKey, parsed)
    if (seq === playRequestSeq) emit({ lyrics: parsed, lyricsLoading: false })
  } catch {
    if (seq === playRequestSeq) emit({ lyrics: [], lyricsLoading: false })
  }
}

export async function playTrack(
  track: MusicTrack,
  opts?: { computer?: SavedComputer; identity?: PhoneIdentity; tracks?: MusicTrack[] },
): Promise<void> {
  const computer = opts?.computer ?? activeComputer
  const identity = opts?.identity ?? activeIdentity
  if (!computer || !identity) return
  activeComputer = computer
  activeIdentity = identity

  const seq = ++playRequestSeq
  const list = opts?.tracks ?? state.tracks
  const idx = list.findIndex(item => item.path === track.path)

  emit({
    ...(opts?.tracks ? { tracks: opts.tracks } : {}),
    currentTrack: track,
    currentIndex: idx,
    buffering: true,
    error: null,
    currentTime: 0,
    duration: track.duration && track.duration > 0 ? track.duration : 0,
    hostDeviceId: computer.hostDeviceId,
  })

  try {
    await ensureAudioMode()
    const token = await ensureMusicMediaToken(computer, identity)
    if (seq !== playRequestSeq) return

    const source = mobileMediaSource(computer, token, `/cloud-drive/api/file?path=${encodeURIComponent(track.path)}`)
    const p = ensurePlayer()
    p.replace({ ...source, name: track.title || track.name })
    p.play()

    try {
      p.setActiveForLockScreen(true, {
        title: track.title || track.stem || track.name,
        artist: track.artist || 'DS Bot 音乐',
        albumTitle: 'DS Bot 云盘音乐',
      }, {
        showSeekForward: true,
        showSeekBackward: true,
      })
    } catch { /* lock screen controls optional on unsupported platforms */ }

    void loadLyricsFor(track, computer, identity, seq)
  } catch (err) {
    if (seq === playRequestSeq) {
      emit({
        buffering: false,
        playing: false,
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }
}

export function togglePlayPause(): void {
  if (!player) return
  if (state.playing) {
    player.pause()
    emit({ playing: false })
  } else {
    player.play()
    emit({ playing: true })
  }
}

export function pauseIfPlaying(): void {
  if (!player || !state.playing) return
  try { player.pause() } catch { /* ignore */ }
  emit({ playing: false })
}

export async function seekToSeconds(seconds: number): Promise<void> {
  if (!player) return
  const clamped = Math.max(0, Math.min(seconds, state.duration || seconds))
  emit({ currentTime: clamped })
  try {
    await player.seekTo(clamped)
  } catch { /* ignore */ }
}

export async function nextTrack(): Promise<void> {
  const { tracks, currentIndex, playMode } = state
  if (tracks.length === 0) return
  let nextIdx: number
  if (playMode === 'shuffle' && tracks.length > 1) {
    do {
      nextIdx = Math.floor(Math.random() * tracks.length)
    } while (nextIdx === currentIndex)
  } else {
    nextIdx = currentIndex < 0 ? 0 : (currentIndex + 1) % tracks.length
  }
  await playTrack(tracks[nextIdx])
}

export async function prevTrack(): Promise<void> {
  const { tracks, currentIndex, currentTime } = state
  if (tracks.length === 0) return
  if (currentTime > 4) {
    await seekToSeconds(0)
    return
  }
  const prevIdx = currentIndex <= 0 ? tracks.length - 1 : currentIndex - 1
  await playTrack(tracks[prevIdx])
}

export function cyclePlayMode(): MusicPlayMode {
  const order: MusicPlayMode[] = ['all', 'single', 'shuffle']
  const next = order[(order.indexOf(state.playMode) + 1) % order.length]
  emit({ playMode: next })
  return next
}

export function stopPlayback(): void {
  playRequestSeq += 1
  try {
    player?.pause()
    player?.clearLockScreenControls()
  } catch { /* ignore */ }
  emit({
    currentTrack: null,
    currentIndex: -1,
    playing: false,
    buffering: false,
    currentTime: 0,
    duration: 0,
    lyrics: [],
  })
}

export async function fetchMusicLibrary(
  computer: SavedComputer,
  identity: PhoneIdentity,
): Promise<MusicTrack[]> {
  const res = await mobileProxyJson<{ ok: boolean; tracks?: MusicTrack[] }>(
    computer,
    identity,
    '/music-api/library',
  )
  const tracks = Array.isArray(res?.tracks) ? res.tracks : []
  setMusicContext(computer, identity, tracks)
  return tracks
}
