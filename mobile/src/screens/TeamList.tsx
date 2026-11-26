import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View, SectionList } from 'react-native'
import type { Agent, Bot, Room } from '../connection.ts'
import { useTeam } from '../team/context.tsx'
import { botHasPending, roomHasPending } from '../nav/pending.ts'
import { isUnread, seenVersion, subscribeSeen } from '../team/seen.ts'
import { sortTimestampOf } from '../team/tail-fallback.ts'
import { listTime, t } from '../ui/i18n.ts'
import { rgba, shadow, type as typeScale, useTheme } from '../ui/tokens.ts'
import { Avatar, RoomAvatar } from '../ui/marks.tsx'
import { ChevronRightIcon, FishLogo, PinMarkIcon } from '../ui/icons.tsx'
import { workPhrase } from '../ui/phrases.ts'
import { prefetchChat } from './Chat.tsx'
import { cleanPreview } from './chat/settled.ts'

export interface ChatTarget { kind: 'bot' | 'room' | 'agent'; id: string }

type FilterTab = 'all' | 'working' | 'rooms'

const WARMUP_COUNT = 3

// Option A minimalist IM team list: filter pills on top, full-width Main Bot hero card(s),
// and a clean rounded grouped card for the rest of the team, with timestamps, live status
// chips, and markdown-stripped previews in both light and dark modes.
export function TeamList({ onOpen, onOpenNeeds, pendingCount = 0, query = '', current }: {
  onOpen: (target: ChatTarget) => void
  onOpenNeeds?: () => void
  pendingCount?: number
  query?: string
  current?: string
}) {
  const { team, error, computer, call } = useTeam()
  const { p, dark } = useTheme()
  const hostId = computer?.hostDeviceId ?? ''
  const [filter, setFilter] = useState<FilterTab>('all')
  useSyncExternalStore(subscribeSeen, seenVersion)

  const prefetch = useCallback((target: ChatTarget) => {
    if (hostId !== '') prefetchChat(call, hostId, target)
  }, [call, hostId])

  const bots = Array.isArray(team?.bots) ? team.bots : []
  const rooms = Array.isArray(team?.rooms) ? team.rooms : []
  const mains = useMemo(() => new Set(team?.mainBotIds ?? []), [team?.mainBotIds])
  const needle = query.trim().toLowerCase()
  const workBots = team?.work?.bots ?? {}
  const workRooms = team?.work?.rooms ?? {}
  const waiting = team?.work?.waiting ?? {}
  const questions = team?.questions ?? {}
  const approvals = (Array.isArray(team?.work?.approvals) ? team.work.approvals : []).filter(a => a?.answerable !== false)

  const isBotWorking = useCallback((bot: Bot) => {
    if (workBots[bot.id] !== undefined || team?.activity?.[bot.id] !== undefined) return true
    return Object.values(workRooms).some(list => Array.isArray(list) && list.some(e => e?.botId === bot.id))
  }, [workBots, team?.activity, workRooms])

  const isRoomWorking = useCallback((room: Room) => (workRooms[room.id] ?? []).length > 0, [workRooms])

  const visibleRoomsCount = useMemo(() => rooms.filter(r => r.hidden !== true).length, [rooms])
  const workingCount = useMemo(() => {
    let count = 0
    for (const bot of bots) if (bot.hidden !== true && isBotWorking(bot)) count += 1
    for (const room of rooms) if (room.hidden !== true && isRoomWorking(room)) count += 1
    return count
  }, [bots, rooms, isBotWorking, isRoomWorking])

  const mainList = useMemo(() => {
    if (filter === 'rooms') return []
    return bots.filter(bot => {
      if (!mains.has(bot.id) || bot.hidden === true) return false
      if (needle !== '' && !(bot.name ?? '').toLowerCase().includes(needle)) return false
      if (filter === 'working' && !isBotWorking(bot)) return false
      return true
    })
  }, [bots, mains, needle, filter, isBotWorking])

  const agentList = useMemo(() => {
    if (filter !== 'all') return []
    return (Array.isArray(team?.agents) ? team.agents : []).filter(agent => needle === '' || agentName(agent).toLowerCase().includes(needle))
  }, [team?.agents, needle, filter])

  const entries = useMemo(() => {
    const botItems = filter === 'rooms'
      ? []
      : bots
        .filter(bot => !mains.has(bot.id) && bot.hidden !== true)
        .filter(bot => filter !== 'working' || isBotWorking(bot))
        .map(bot => ({ kind: 'bot' as const, item: bot }))
    const roomItems = rooms
      .filter(room => room.hidden !== true)
      .filter(room => filter !== 'working' || isRoomWorking(room))
      .map(room => ({ kind: 'room' as const, item: room }))
    return [...botItems, ...roomItems]
      .filter(entry => needle === '' || (entry.item.name ?? '').toLowerCase().includes(needle))
      .sort((a, b) => Number(Boolean(b.item.pinned)) - Number(Boolean(a.item.pinned)) || sortTimestampOf(b.item) - sortTimestampOf(a.item))
  }, [bots, rooms, mains, needle, filter, isBotWorking, isRoomWorking])

  // Warm the cache for the top visible chats once the list settles so the first tap
  // renders messages on frame 0 instead of waiting for an RPC round-trip.
  const warmupTargets = useMemo<ChatTarget[]>(() => {
    if (needle !== '' || filter !== 'all') return []
    const targets: ChatTarget[] = []
    for (const main of mainList) targets.push({ kind: 'bot', id: main.id })
    for (const entry of entries) {
      if (targets.length >= WARMUP_COUNT) break
      targets.push({ kind: entry.kind, id: entry.item.id })
    }
    return targets.slice(0, WARMUP_COUNT)
  }, [mainList, entries, needle, filter])
  const warmupKey = warmupTargets.map(target => `${target.kind}:${target.id}`).join(',')
  useEffect(() => {
    if (hostId === '' || warmupTargets.length === 0) return
    const timer = setTimeout(() => {
      for (const target of warmupTargets) prefetchChat(call, hostId, target)
    }, 400)
    return () => clearTimeout(timer)
  }, [call, hostId, warmupKey])

  const preview = (bot: Bot): string | undefined => {
    const sessionId = bot.sessionId ?? bot.id
    if (questions[sessionId] !== undefined || team?.views?.[sessionId] !== undefined) return t('Waiting for your answer')
    if (approvals.some(a => a?.botId === bot.id)) return t('Waiting for your approval')
    const doing = workBots[bot.id] ?? team?.activity?.[bot.id]
    if (doing !== undefined) return `${workPhrase(doing)}…`
    const groupWork = Object.entries(workRooms).find(([, list]) => Array.isArray(list) && list.some(e => e?.botId === bot.id))
    const workingEntry = groupWork?.[1]?.find(e => e?.botId === bot.id)
    if (groupWork && workingEntry !== undefined) {
      const room = team?.rooms?.find(r => r.id === groupWork[0])
      return `${room?.name ?? t('a group chat')} · ${workPhrase(workingEntry)}…`
    }
    const waits = waiting[bot.id]
    if (waits !== undefined && (waits.bots?.length || waits.rooms?.length)) return t('Waiting for your answer')
    return cleanPreview(bot.preview) ?? bot.role
  }

  const roomPreview = (room: Room): string | undefined => {
    if (approvals.some(a => a?.roomId === room.id)) return t('Waiting for your approval')
    const members = Array.isArray(workRooms[room.id]) ? workRooms[room.id] : []
    if (members.length > 0) {
      const name = bots.find(b => b.id === members[0]?.botId)?.name ?? ''
      return `${name} · ${workPhrase(members[0])}…${members.length > 1 ? ` +${members.length - 1}` : ''}`
    }
    return cleanPreview(room.preview)
  }

  const totalCount = entries.length

  return (
    <View style={styles.root}>
      {error ? <Text style={[typeScale.small, { color: p.danger, paddingHorizontal: 18, paddingBottom: 6 }]} accessibilityRole="alert">{error}</Text> : null}
      <SectionList
        sections={[{ data: entries }]}
        keyExtractor={entry => `${entry.kind}-${entry.item.id}`}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View>
            {team !== null ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
                <FilterPill label={t('All')} active={filter === 'all'} p={p} onPress={() => setFilter('all')} />
                <FilterPill label={t('Working')} count={workingCount > 0 ? workingCount : undefined} active={filter === 'working'} p={p} onPress={() => setFilter(curr => (curr === 'working' ? 'all' : 'working'))} />
                {visibleRoomsCount > 0 ? (
                  <FilterPill label={t('Groups')} active={filter === 'rooms'} p={p} onPress={() => setFilter(curr => (curr === 'rooms' ? 'all' : 'rooms'))} />
                ) : null}
                {pendingCount > 0 && onOpenNeeds !== undefined ? (
                  <FilterPill label={t('Pending')} count={pendingCount} accentCount active={false} p={p} onPress={onOpenNeeds} />
                ) : null}
              </ScrollView>
            ) : null}

            {mainList.length > 0 ? (
              <View style={styles.heroWrap}>
                {mainList.map(main => {
                  const working = isBotWorking(main)
                  const hasPending = botHasPending(team, main)
                  const unread = isUnread(hostId, main.id, main.lastAt, current === main.id)
                  const statusText = preview(main) ?? t('Standby')
                  const stamp = listTime(main.lastAt)
                  return (
                    <Pressable key={main.id} accessibilityRole="button" accessibilityLabel={`${main.name}, ${t('Main Bot')}`}
                      onPressIn={() => prefetch({ kind: 'bot', id: main.id })}
                      onPress={() => onOpen({ kind: 'bot', id: main.id })}
                      style={({ pressed }) => [
                        styles.heroCard,
                        {
                          backgroundColor: pressed ? p.hover : p.card,
                          borderColor: dark ? rgba(p.accent, 0.34) : p.line,
                        },
                        shadow(1),
                      ]}>
                      <Avatar bot={main} dark={dark} size={50} ring={p.card} main working={working} waiting={hasPending} />
                      <View style={styles.heroBody}>
                        <View style={styles.heroTopRow}>
                          <Text style={[styles.heroName, { color: p.ink }]} numberOfLines={1}>{main.name}</Text>
                          {main.role ? (
                            <View style={[styles.heroRolePill, { backgroundColor: rgba(p.accent, dark ? 0.22 : 0.11) }]}>
                              <Text style={[styles.heroRoleText, { color: p.accent }]} numberOfLines={1}>{main.role}</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={[styles.heroSubtitle, { color: working ? p.green : p.ink2 }]} numberOfLines={1}>{statusText}</Text>
                      </View>
                      <View style={styles.heroRight}>
                        {stamp !== '' ? <Text style={[styles.timeText, { color: p.ink3 }]}>{stamp}</Text> : null}
                        <View style={styles.heroRightIcons}>
                          {unread ? <View style={[styles.unreadDot, { backgroundColor: p.accent }]} /> : null}
                          <ChevronRightIcon size={15} color={p.ink3} />
                        </View>
                      </View>
                    </Pressable>
                  )
                })}
              </View>
            ) : null}

            {agentList.length > 0 ? (
              <View style={[styles.agentCard, { backgroundColor: p.card, borderColor: p.line }, shadow(1)]}>
                {agentList.map((agent, idx) => (
                  <View key={agent.id}>
                    {idx > 0 ? <View style={[styles.divider, { backgroundColor: p.line }]} /> : null}
                    <AgentRow agent={agent} p={p} selected={current === agent.id} onPressIn={() => prefetch({ kind: 'agent', id: agent.id })} onPress={() => onOpen({ kind: 'agent', id: agent.id })} />
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item: entry, index }) => {
          const isFirst = index === 0
          const isLast = index === totalCount - 1
          return (
            <View style={[
              styles.groupRowWrap,
              { backgroundColor: p.card, borderColor: p.line },
              isFirst && styles.groupFirst,
              isLast && styles.groupLast,
              isFirst && shadow(1),
            ]}>
              {entry.kind === 'bot' ? (
                <BotRow
                  bot={entry.item}
                  p={p}
                  dark={dark}
                  mains={mains}
                  waiting={botHasPending(team, entry.item)}
                  working={isBotWorking(entry.item)}
                  preview={preview(entry.item)}
                  stamp={listTime(entry.item.lastAt)}
                  selected={current === entry.item.id}
                  unread={isUnread(hostId, entry.item.id, entry.item.lastAt, current === entry.item.id)}
                  onPressIn={() => prefetch({ kind: 'bot', id: entry.item.id })}
                  onPress={() => onOpen({ kind: 'bot', id: entry.item.id })}
                />
              ) : (
                <RoomRow
                  room={entry.item}
                  bots={bots}
                  p={p}
                  dark={dark}
                  waiting={roomHasPending(team, entry.item)}
                  working={isRoomWorking(entry.item)}
                  preview={roomPreview(entry.item)}
                  stamp={listTime(entry.item.lastAt)}
                  selected={current === entry.item.id}
                  unread={isUnread(hostId, entry.item.id, entry.item.lastAt, current === entry.item.id)}
                  onPressIn={() => prefetch({ kind: 'room', id: entry.item.id })}
                  onPress={() => onOpen({ kind: 'room', id: entry.item.id })}
                />
              )}
              {!isLast ? <View style={[styles.divider, { backgroundColor: p.line }]} /> : null}
            </View>
          )
        }}
        ListEmptyComponent={
          mainList.length === 0 ? (
            <Text style={[typeScale.small, { color: p.ink3, textAlign: 'center', marginTop: 44 }]}>
              {team === null ? t('Connecting…') : t('No matching chats')}
            </Text>
          ) : undefined
        }
      />
    </View>
  )
}

function FilterPill({ label, count, accentCount, active, p, onPress }: {
  label: string; count?: number; accentCount?: boolean; active: boolean; p: ReturnType<typeof useTheme>['p']; onPress: () => void
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        {
          backgroundColor: active ? p.accent : pressed ? p.hover : p.card,
          borderColor: active ? p.accent : p.line,
        },
      ]}>
      <Text style={[styles.pillText, { color: active ? p.accentInk : p.ink2, fontWeight: active ? '600' : '500' }]}>{label}</Text>
      {count !== undefined ? (
        <View style={[
          styles.pillCount,
          { backgroundColor: active ? 'rgba(255,255,255,0.22)' : accentCount ? p.accent : p.hover },
        ]}>
          <Text style={[styles.pillCountText, { color: active || accentCount ? p.accentInk : p.ink2 }]}>{count}</Text>
        </View>
      ) : null}
    </Pressable>
  )
}

function StatusRight({ working, waiting, unread, p, dark }: {
  working: boolean; waiting: boolean; unread?: boolean; p: ReturnType<typeof useTheme>['p']; dark: boolean
}) {
  if (working) {
    return (
      <View style={[styles.statusPill, { backgroundColor: rgba(p.green, dark ? 0.18 : 0.12) }]}>
        <View style={[styles.statusDot, { backgroundColor: p.green }]} />
        <Text style={[styles.statusText, { color: p.green }]}>{t('Processing')}</Text>
      </View>
    )
  }
  if (waiting) {
    return (
      <View style={[styles.statusPill, { backgroundColor: rgba(p.accent, dark ? 0.22 : 0.12) }]}>
        <Text style={[styles.statusText, { color: p.accent }]}>{t('Pending')}</Text>
      </View>
    )
  }
  if (unread === true) {
    return <View style={[styles.unreadDot, { backgroundColor: p.accent }]} />
  }
  return null
}

function BotRow({ bot, p, dark, mains, waiting, working, preview, stamp, unread, selected, onPressIn, onPress }: {
  bot: Bot; p: ReturnType<typeof useTheme>['p']; dark: boolean; mains: Set<string>
  waiting: boolean; working: boolean; preview?: string; stamp: string; unread?: boolean; selected?: boolean; onPressIn?: () => void; onPress: () => void
}) {
  return (
    <Pressable accessibilityRole="button" onPressIn={onPressIn} onPress={onPress}
      style={({ pressed }) => [styles.row, (pressed || selected) && { backgroundColor: p.hover }]}>
      <Avatar bot={bot} dark={dark} size={44} ring={p.card} main={mains.has(bot.id)} working={working} waiting={waiting} />
      <View style={styles.rowBody}>
        <View style={styles.topLine}>
          <View style={styles.nameCluster}>
            <Text style={[styles.rowName, { color: p.ink, fontWeight: unread ? '600' : '500' }]} numberOfLines={1}>{bot.name}</Text>
            {bot.pinned === true ? <PinMarkIcon size={12} /> : null}
          </View>
          {stamp !== '' ? <Text style={[styles.timeText, { color: p.ink3 }]}>{stamp}</Text> : null}
        </View>
        <View style={styles.bottomLine}>
          <Text style={[styles.rowPreview, { color: p.ink2 }]} numberOfLines={1}>{preview ?? ''}</Text>
          <StatusRight working={working} waiting={waiting} unread={unread} p={p} dark={dark} />
        </View>
      </View>
    </Pressable>
  )
}

export const agentName = (agent: Agent) => agent.name ?? 'DSH Agent'

function AgentRow({ agent, p, selected, onPressIn, onPress }: { agent: Agent; p: ReturnType<typeof useTheme>['p']; selected?: boolean; onPressIn?: () => void; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPressIn={onPressIn} onPress={onPress}
      style={({ pressed }) => [styles.row, (pressed || selected) && { backgroundColor: p.hover }]}>
      <View style={[styles.agentMark, { backgroundColor: p.hover }]}><FishLogo size={24} /></View>
      <View style={styles.rowBody}>
        <Text style={[styles.rowName, { color: p.ink, fontWeight: '500' }]} numberOfLines={1}>{agentName(agent)}</Text>
      </View>
      <ChevronRightIcon size={15} color={p.ink3} />
    </Pressable>
  )
}

function RoomRow({ room, bots, p, dark, waiting, working, preview, stamp, unread, selected, onPressIn, onPress }: {
  room: Room; bots: Bot[]; p: ReturnType<typeof useTheme>['p']; dark: boolean
  waiting: boolean; working: boolean; preview?: string; stamp: string; unread?: boolean; selected?: boolean; onPressIn?: () => void; onPress: () => void
}) {
  return (
    <Pressable accessibilityRole="button" onPressIn={onPressIn} onPress={onPress}
      style={({ pressed }) => [styles.row, (pressed || selected) && { backgroundColor: p.hover }]}>
      <View>
        <RoomAvatar room={room} bots={bots} dark={dark} size={44} ring={p.card} />
        {waiting ? (
          <View style={[styles.waitDot, { borderColor: p.card }]}>
            <View style={[styles.waitIn, { backgroundColor: p.accent }]}>
              <Text style={{ color: '#fff', fontSize: 9, fontWeight: '600', textAlign: 'center', lineHeight: 11 }}>?</Text>
            </View>
          </View>
        ) : working ? (
          <View style={[styles.waitDot, { borderColor: p.card }]}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: p.green }} />
          </View>
        ) : null}
      </View>
      <View style={styles.rowBody}>
        <View style={styles.topLine}>
          <View style={styles.nameCluster}>
            <Text style={[styles.rowName, { color: p.ink, fontWeight: unread ? '600' : '500' }]} numberOfLines={1}>{room.name}</Text>
            {room.pinned === true ? <PinMarkIcon size={12} /> : null}
          </View>
          {stamp !== '' ? <Text style={[styles.timeText, { color: p.ink3 }]}>{stamp}</Text> : null}
        </View>
        <View style={styles.bottomLine}>
          <Text style={[styles.rowPreview, { color: p.ink2 }]} numberOfLines={1}>{preview ?? ''}</Text>
          <StatusRight working={working} waiting={waiting} unread={unread} p={p} dark={dark} />
        </View>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  listContent: { paddingBottom: 24 },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 2, paddingBottom: 12 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, paddingHorizontal: 13, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
  pillText: { fontSize: 13, lineHeight: 18 },
  pillCount: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center' },
  pillCountText: { fontSize: 11, fontWeight: '600', fontVariant: ['tabular-nums'] },

  heroWrap: { gap: 10, paddingHorizontal: 14, marginBottom: 12 },
  heroCard: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 13, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
  heroBody: { flex: 1, minWidth: 0, gap: 4 },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  heroName: { fontSize: 17, lineHeight: 22, fontWeight: '600', flexShrink: 1 },
  heroRolePill: { borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2, maxWidth: 110 },
  heroRoleText: { fontSize: 11, lineHeight: 15, fontWeight: '600' },
  heroSubtitle: { fontSize: 13.5, lineHeight: 19 },
  heroRight: { alignItems: 'flex-end', justifyContent: 'space-between', alignSelf: 'stretch', paddingVertical: 2 },
  heroRightIcons: { flexDirection: 'row', alignItems: 'center', gap: 6 },

  agentCard: { marginHorizontal: 14, marginBottom: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  groupRowWrap: { marginHorizontal: 14, borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  groupFirst: { borderTopLeftRadius: 16, borderTopRightRadius: 16, borderTopWidth: StyleSheet.hairlineWidth },
  groupLast: { borderBottomLeftRadius: 16, borderBottomRightRadius: 16, borderBottomWidth: StyleSheet.hairlineWidth },

  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10, paddingHorizontal: 14 },
  rowBody: { flex: 1, minWidth: 0, gap: 3 },
  topLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  nameCluster: { flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1, minWidth: 0 },
  rowName: { fontSize: 16, lineHeight: 21, flexShrink: 1 },
  bottomLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rowPreview: { fontSize: 13.5, lineHeight: 19, flex: 1, minWidth: 0 },
  timeText: { fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
  unreadDot: { width: 8, height: 8, borderRadius: 4 },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 2 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 11, lineHeight: 15, fontWeight: '600' },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 70 },

  agentMark: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  waitDot: { position: 'absolute', bottom: -2, right: -2, width: 18, height: 18, borderRadius: 9, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  waitIn: { width: 12, height: 12, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
})
