import { useSyncExternalStore } from 'react'
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio'
import type { PhoneIdentity, SavedComputer } from '../../store.ts'
import { gatewayBaseUrl, mobileAuthHeaders } from '../../nav/panels.ts'
import { getMediaToken } from '../../plugins/api.ts'
import { pauseIfPlaying as pauseMusicIfPlaying } from '../../plugins/music/music-store.ts'
import { cleanTextForTts, ttsPreviewOf } from './tts-text.ts'

export type TtsRate = 1 | 1.25 | 1.5 | 2
export const TTS_RATES: readonly TtsRate[] = [1, 1.25, 1.5, 2]

export interface TtsState {
  status: 'idle' | 'loading' | 'playing' | 'paused' | 'error'
  messageKey: string | null
  chatKey: string | null
  preview: string
  rate: TtsRate
  currentTime: number
  duration: number
  error: string | null
}

const initialState: TtsState = {
  status: 'idle',
  messageKey: null,
  chatKey: null,
  preview: '',
  rate: 1,
  currentTime: 0,
  duration: 0,
  error: null,
}

let state: TtsState = initialState
const listeners = new Set<() => void>()

let player: AudioPlayer | null = null
let audioModeReady = false
let playSeq = 0
let activeSessionId: string | null = null
let activeComputer: SavedComputer | null = null
let activeIdentity: PhoneIdentity | null = null
let lastRequest: {
  computer: SavedComputer
  identity: PhoneIdentity
  rawText: string
  messageKey: string
  chatKey: string
  speakerLabel?: string
} | null = null
let appliedRateForSeq = -1
let hasStartedPlayingForSeq = false

function emit(patch: Partial<TtsState>) {
  state = { ...state, ...patch }
  for (const fn of listeners) fn()
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

function getSnapshot(): TtsState {
  return state
}

export function useTtsState(): TtsState {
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
  } catch { /* best-effort */ }
}

function applyPlaybackRate(p: AudioPlayer, rate: TtsRate) {
  try {
    p.shouldCorrectPitch = true
    p.setPlaybackRate(rate, 'high')
  } catch {
    try { p.setPlaybackRate(rate) } catch { /* ignore */ }
  }
}

function ensurePlayer(): AudioPlayer {
  if (player !== null) return player
  // Low forward buffer duration lets ExoPlayer start streaming MP3 playback within ~1s
  const p = createAudioPlayer(null, {
    updateInterval: 250,
    keepAudioSessionActive: true,
    preferredForwardBufferDuration: 2,
  })
  p.addListener('playbackStatusUpdate', (status) => {
    if (state.status === 'idle' || state.status === 'error') return

    if (status.didJustFinish) {
      activeSessionId = null
      try { p.clearLockScreenControls() } catch { /* ignore */ }
      emit({
        status: 'idle',
        messageKey: null,
        chatKey: null,
        preview: '',
        currentTime: 0,
        duration: 0,
        error: null,
      })
      return
    }

    if (status.playing) {
      hasStartedPlayingForSeq = true
      if (appliedRateForSeq !== playSeq) {
        appliedRateForSeq = playSeq
        if (state.rate !== 1) applyPlaybackRate(p, state.rate)
      }
      emit({
        status: 'playing',
        currentTime: status.currentTime,
        duration: status.duration > 0 ? status.duration : state.duration,
        error: null,
      })
      return
    }

    // While waiting for first streamed bytes, stay in 'loading' until playback starts
    if (!hasStartedPlayingForSeq) {
      if (status.isBuffering || state.status === 'loading') {
        emit({ status: 'loading' })
      }
      return
    }

    // Already started playing previously -> either buffering mid-stream or user paused (incl. lock screen)
    if (status.isBuffering) {
      emit({ status: 'loading', currentTime: status.currentTime })
    } else if (state.status === 'playing') {
      emit({ status: 'paused', currentTime: status.currentTime })
    }
  })
  player = p
  return p
}

function cancelServerSessionBestEffort(
  sessionId: string | null,
  computer: SavedComputer | null,
  identity: PhoneIdentity | null,
) {
  if (!sessionId || !computer || !identity) return
  const base = gatewayBaseUrl(computer.server)
  if (!base) return
  const pathname = '/api/mobile/tts/cancel'
  const headers = {
    'Content-Type': 'application/json',
    ...mobileAuthHeaders({ identity, computer, method: 'POST', pathname }),
  }
  void fetch(`${base}${pathname}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ id: sessionId }),
  }).catch(() => {})
}

export function stopTts(): void {
  const prevId = activeSessionId
  const prevComputer = activeComputer
  const prevIdentity = activeIdentity
  playSeq += 1
  activeSessionId = null
  hasStartedPlayingForSeq = false
  appliedRateForSeq = -1
  try {
    player?.pause()
    player?.clearLockScreenControls()
  } catch { /* ignore */ }
  cancelServerSessionBestEffort(prevId, prevComputer, prevIdentity)
  emit({
    status: 'idle',
    messageKey: null,
    chatKey: null,
    preview: '',
    currentTime: 0,
    duration: 0,
    error: null,
  })
}

export function toggleTtsPlayPause(): void {
  if (!player) return
  if (state.status === 'playing') {
    try { player.pause() } catch { /* ignore */ }
    emit({ status: 'paused' })
  } else if (state.status === 'paused') {
    applyPlaybackRate(player, state.rate)
    try { player.play() } catch { /* ignore */ }
    emit({ status: 'playing' })
  }
}

export function cycleTtsRate(): TtsRate {
  const idx = TTS_RATES.indexOf(state.rate)
  const next = TTS_RATES[(idx + 1) % TTS_RATES.length]
  emit({ rate: next })
  if (player && (state.status === 'playing' || state.status === 'paused' || state.status === 'loading')) {
    applyPlaybackRate(player, next)
  }
  return next
}

export async function retryTts(): Promise<void> {
  if (!lastRequest) return
  await speakMessage(lastRequest)
}

export async function speakMessage(input: {
  computer: SavedComputer
  identity: PhoneIdentity
  rawText: string
  messageKey: string
  chatKey: string
  speakerLabel?: string
}): Promise<{ ok: boolean; error?: string }> {
  const spoken = cleanTextForTts(input.rawText)
  if (!spoken) {
    return { ok: false, error: '这条消息没有可朗读的文字' }
  }

  const base = gatewayBaseUrl(input.computer.server)
  if (!base) {
    return { ok: false, error: '未连接到主机网关' }
  }

  // Cancel any previous TTS session & pause background music to avoid audio overlap
  const prevId = activeSessionId
  const prevComputer = activeComputer
  const prevIdentity = activeIdentity
  if (prevId) {
    activeSessionId = null
    cancelServerSessionBestEffort(prevId, prevComputer, prevIdentity)
  }
  pauseMusicIfPlaying()

  const seq = ++playSeq
  activeComputer = input.computer
  activeIdentity = input.identity
  lastRequest = input
  hasStartedPlayingForSeq = false
  appliedRateForSeq = -1

  const preview = ttsPreviewOf(spoken)
  emit({
    status: 'loading',
    messageKey: input.messageKey,
    chatKey: input.chatKey,
    preview,
    currentTime: 0,
    duration: 0,
    error: null,
  })

  try {
    await ensureAudioMode()
    if (seq !== playSeq) return { ok: false }

    // Run prepare (X25519 + HMAC) and mediaToken fetch in parallel for minimal latency
    const preparePath = '/api/mobile/tts/prepare'
    const prepareHeaders = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...mobileAuthHeaders({
        identity: input.identity,
        computer: input.computer,
        method: 'POST',
        pathname: preparePath,
      }),
    }

    const controller = typeof AbortController === 'function' ? new AbortController() : undefined
    const timer = controller ? setTimeout(() => controller.abort(), 15_000) : undefined

    const [prepareRes, mediaToken] = await Promise.all([
      fetch(`${base}${preparePath}`, {
        method: 'POST',
        headers: prepareHeaders,
        body: JSON.stringify({ text: spoken }),
        signal: controller?.signal,
      }).finally(() => { if (timer !== undefined) clearTimeout(timer) }),
      getMediaToken(input.computer, input.identity),
    ])

    const prepareText = await prepareRes.text()
    let parsed: { ok?: boolean; id?: string; error?: string } | null = null
    try { parsed = prepareText ? JSON.parse(prepareText) : null } catch { /* ignore */ }

    if (!prepareRes.ok || parsed?.ok !== true || typeof parsed?.id !== 'string') {
      const msg =
        prepareRes.status === 401
          ? '设备鉴权失败，请重新配对'
          : prepareRes.status === 503
            ? '电脑端尚未配置语音合成'
            : typeof parsed?.error === 'string' && parsed.error !== ''
              ? parsed.error
              : `语音准备失败（HTTP ${prepareRes.status}）`
      throw new Error(msg)
    }

    if (seq !== playSeq) {
      cancelServerSessionBestEffort(parsed.id, input.computer, input.identity)
      return { ok: false }
    }

    activeSessionId = parsed.id
    const streamUrl = `${base}/api/mobile/tts/stream/${encodeURIComponent(parsed.id)}`
    const p = ensurePlayer()
    p.replace({
      uri: streamUrl,
      headers: { Authorization: `Bearer ${mediaToken}` },
      name: input.speakerLabel ? `${input.speakerLabel} 语音朗读` : 'DS Bot 语音朗读',
    })
    applyPlaybackRate(p, state.rate)
    p.play()

    // Register Android/iOS lock-screen media controls so background/screen-off playback stays alive
    try {
      p.setActiveForLockScreen(
        true,
        {
          title: preview || '语音朗读',
          artist: input.speakerLabel || 'DS Bot 语音朗读',
          albumTitle: 'DS Bot',
        },
        {
          showSeekForward: false,
          showSeekBackward: false,
        },
      )
    } catch { /* optional on unsupported platforms */ }

    return { ok: true }
  } catch (err) {
    const rawMsg = err instanceof Error && err.name === 'AbortError'
      ? '连接超时，请重试'
      : err instanceof Error
        ? err.message
        : String(err)
    if (seq === playSeq) {
      emit({ status: 'error', error: rawMsg })
    }
    return { ok: false, error: rawMsg }
  }
}
