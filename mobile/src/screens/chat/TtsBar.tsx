import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Path, Rect } from 'react-native-svg'
import { type as typeScale, useTheme } from '../../ui/tokens.ts'
import { cycleTtsRate, retryTts, stopTts, toggleTtsPlayPause, useTtsState } from './tts-store.ts'

function SpeakerGlyph({ color, size = 15 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M11 5L6 9H3v6h3l5 4V5z"
        stroke={color}
        strokeWidth={1.9}
        strokeLinejoin="round"
      />
      <Path
        d="M15.5 8.5a5 5 0 010 7M18.5 6a8.5 8.5 0 010 12"
        stroke={color}
        strokeWidth={1.9}
        strokeLinecap="round"
      />
    </Svg>
  )
}

function PlayGlyph({ color }: { color: string }) {
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24" fill={color}>
      <Path d="M8 5.2v13.6L19 12z" />
    </Svg>
  )
}

function PauseGlyph({ color }: { color: string }) {
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24" fill={color}>
      <Rect x="6" y="5" width="4.5" height="14" rx="1.2" />
      <Rect x="13.5" y="5" width="4.5" height="14" rx="1.2" />
    </Svg>
  )
}

function StopGlyph({ color }: { color: string }) {
  return (
    <Svg width={13} height={13} viewBox="0 0 24 24" fill={color}>
      <Rect x="5" y="5" width="14" height="14" rx="2.5" />
    </Svg>
  )
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return ''
  const total = Math.floor(sec)
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

export function TtsBar({ compact = false }: { compact?: boolean }) {
  const { p } = useTheme()
  const tts = useTtsState()

  if (tts.status === 'idle') return null

  const isError = tts.status === 'error'
  const isLoading = tts.status === 'loading'
  const isPlaying = tts.status === 'playing'
  const elapsed = formatClock(tts.currentTime)
  const statusLabel = isError
    ? (tts.error || '朗读失败')
    : isLoading
      ? '正在合成语音…'
      : isPlaying
        ? (elapsed ? `朗读中 ${elapsed}` : '朗读中')
        : (elapsed ? `已暂停 ${elapsed}` : '已暂停')

  const rateLabel = tts.rate === 1 ? '1x' : `${tts.rate}x`

  return (
    <View
      style={[
        styles.bar,
        compact ? styles.barCompact : styles.barInChat,
        {
          backgroundColor: p.card,
          borderColor: isError ? p.danger : p.line,
        },
      ]}
    >
      <View style={[styles.badge, { backgroundColor: isError ? `${p.danger}18` : `${p.accent}18` }]}>
        {isLoading ? (
          <ActivityIndicator size="small" color={p.accent} />
        ) : (
          <SpeakerGlyph color={isError ? p.danger : p.accent} />
        )}
      </View>

      <View style={styles.meta}>
        <Text
          numberOfLines={1}
          style={[
            typeScale.caption,
            { color: isError ? p.danger : p.ink, fontWeight: '600', includeFontPadding: false },
          ]}
        >
          {statusLabel}
        </Text>
        {!isError && tts.preview !== '' ? (
          <Text
            numberOfLines={1}
            style={[typeScale.caption, { color: p.ink3, marginTop: 1, includeFontPadding: false }]}
          >
            {tts.preview}
          </Text>
        ) : null}
      </View>

      {isError ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="重试朗读"
          onPress={() => void retryTts()}
          style={({ pressed }) => [
            styles.pillBtn,
            { backgroundColor: `${p.accent}1A`, borderColor: `${p.accent}55`, opacity: pressed ? 0.75 : 1 },
          ]}
        >
          <Text style={[typeScale.caption, { color: p.accent, fontWeight: '600', includeFontPadding: false }]}>重试</Text>
        </Pressable>
      ) : (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`切换倍速，当前 ${rateLabel}`}
            onPress={() => { cycleTtsRate() }}
            style={({ pressed }) => [
              styles.rateBtn,
              {
                backgroundColor: tts.rate === 1 ? p.hover : `${p.accent}1A`,
                borderColor: tts.rate === 1 ? p.line : `${p.accent}55`,
                opacity: pressed ? 0.75 : 1,
              },
            ]}
          >
            <Text
              style={[
                typeScale.caption,
                {
                  color: tts.rate === 1 ? p.ink2 : p.accent,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                  includeFontPadding: false,
                },
              ]}
            >
              {rateLabel}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isPlaying ? '暂停朗读' : '继续朗读'}
            disabled={isLoading}
            onPress={toggleTtsPlayPause}
            style={({ pressed }) => [
              styles.iconBtn,
              { backgroundColor: p.hover, opacity: isLoading ? 0.45 : pressed ? 0.75 : 1 },
            ]}
          >
            {isPlaying ? <PauseGlyph color={p.ink} /> : <PlayGlyph color={p.ink} />}
          </Pressable>
        </>
      )}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="停止朗读"
        onPress={stopTts}
        style={({ pressed }) => [
          styles.iconBtn,
          { backgroundColor: p.hover, opacity: pressed ? 0.75 : 1 },
        ]}
      >
        <StopGlyph color={p.ink2} />
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  barInChat: {
    marginHorizontal: 12,
    marginBottom: 6,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
  },
  barCompact: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: 0,
    borderLeftWidth: 0,
    borderRightWidth: 0,
    paddingHorizontal: 14,
  },
  badge: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  meta: {
    flex: 1,
    minWidth: 0,
  },
  rateBtn: {
    minWidth: 42,
    height: 30,
    paddingHorizontal: 8,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillBtn: {
    height: 30,
    paddingHorizontal: 10,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtn: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
