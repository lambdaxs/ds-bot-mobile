import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Path, Rect } from 'react-native-svg'
import { useTeam } from '../../team/context.tsx'
import { type as typeScale, useTheme } from '../../ui/tokens.ts'
import { coverSourceFor, nextTrack, togglePlayPause, useMusicState } from './music-store.ts'
import { PanelMark } from '../../nav/panel-mark.tsx'

function PlaySvg({ color, size = 18 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <Path d="M7 5.5v13l11-6.5z" />
    </Svg>
  )
}

function PauseSvg({ color, size = 18 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <Rect x="6" y="5" width="4" height="14" rx="1.2" />
      <Rect x="14" y="5" width="4" height="14" rx="1.2" />
    </Svg>
  )
}

function NextSvg({ color, size = 18 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <Path d="M5 6v12l9-6z" />
      <Rect x="16" y="6" width="2.5" height="12" rx="1" />
    </Svg>
  )
}

/** Floating global Mini Player bar shown above bottom tabs whenever a track is active. */
export function MiniPlayerBar({ onOpen }: { onOpen: () => void }) {
  const { p } = useTheme()
  const { computer } = useTeam()
  const music = useMusicState()

  if (!music.currentTrack || !computer) return null
  const cover = coverSourceFor(computer, music.mediaToken, music.currentTrack.coverFile)
  const ratio = music.duration > 0 ? Math.min(1, Math.max(0, music.currentTime / music.duration)) : 0

  return (
    <View style={[styles.wrap, { backgroundColor: p.card, borderTopColor: p.line }]}>
      <View style={[styles.progressTrack, { backgroundColor: p.line }]}>
        <View style={[styles.progressFill, { width: `${Math.round(ratio * 100)}%`, backgroundColor: '#ec4899' }]} />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="打开音乐播放器"
        onPress={onOpen}
        style={styles.row}
      >
        {cover ? (
          <Image source={cover} style={styles.cover} />
        ) : (
          <View style={[styles.cover, styles.coverFallback, { backgroundColor: '#ec48991f' }]}>
            <PanelMark kind="music" size={18} color="#ec4899" />
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[typeScale.small, { color: p.ink, fontWeight: '600' }]} numberOfLines={1}>
            {music.currentTrack.title || music.currentTrack.stem || music.currentTrack.name}
          </Text>
          <Text style={{ fontSize: 11, color: p.ink3, marginTop: 1 }} numberOfLines={1}>
            {music.currentTrack.artist || '云盘音乐'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={music.playing ? '暂停' : '播放'}
          onPress={(e) => { e.stopPropagation(); togglePlayPause() }}
          hitSlop={8}
          style={styles.ctrlBtn}
        >
          {music.buffering ? (
            <ActivityIndicator size="small" color={p.ink} />
          ) : music.playing ? (
            <PauseSvg color={p.ink} size={20} />
          ) : (
            <PlaySvg color={p.ink} size={20} />
          )}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="下一首"
          onPress={(e) => { e.stopPropagation(); void nextTrack() }}
          hitSlop={8}
          style={styles.ctrlBtn}
        >
          <NextSvg color={p.ink2} size={19} />
        </Pressable>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { borderTopWidth: StyleSheet.hairlineWidth },
  progressTrack: { height: 2, width: '100%' },
  progressFill: { height: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8 },
  cover: { width: 38, height: 38, borderRadius: 8 },
  coverFallback: { alignItems: 'center', justifyContent: 'center' },
  ctrlBtn: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
})
