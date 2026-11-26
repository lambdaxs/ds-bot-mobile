import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { BottomTabBar, createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { useNavigation, type NavigationProp, type ParamListBase } from '@react-navigation/native'
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { onPrefsChange, readPrefs } from '../store.ts'
import { useTeam } from '../team/context.tsx'
import { isUnread, seenVersion, subscribeSeen } from '../team/seen.ts'
import { ErrorBoundary } from '../ui/error-boundary.tsx'
import { t } from '../ui/i18n.ts'
import { shadow, type as typeScale, useTheme } from '../ui/tokens.ts'
import { Avatar, RoomAvatar } from '../ui/marks.tsx'
import { ChevronLeftIcon, CompassIcon, FishLogo, PeopleIcon, PersonIcon, SearchIcon, SideIcon } from '../ui/icons.tsx'
import { ChatView, prefetchChat } from '../screens/Chat.tsx'
import { NeedsYou } from '../screens/NeedsYou.tsx'
import { Settings } from '../screens/Settings.tsx'
import { PanelScreen } from '../screens/Panel.tsx'
import { MiniPlayerBar } from '../plugins/music/MiniPlayerBar.tsx'
import { TtsBar } from '../screens/chat/TtsBar.tsx'
import { BotsTab, DiscoverTab, MineTab, TabNavCtx, type TabNav } from './Tabs.tsx'
import { BotDetails, BotEdit, NewBot, NewGroup, GroupDetails, GroupSettings, Memory, Schedules, Folder, Usage, Computers, Secrets } from '../screens/manage.tsx'
import { Providers, Connectors, Capabilities, TeamUsage, Location, Updates, About } from '../screens/settings-pages.tsx'
import { Side } from '../screens/side.tsx'
import { BotBrowser } from '../screens/manage.tsx'
import type { Agent, Bot, Room } from '../connection.ts'
import { pendingCountOf } from './pending.ts'
import { activeChatTarget, openChat } from './open-chat.ts'
import { resolveChatDeepLink, type ChatDeepLink } from './deep-link.ts'
import { Sheet, SheetHeader } from './sheet.tsx'
import type { ChatTarget } from '../screens/TeamList.tsx'

const Stack = createNativeStackNavigator()
const Tab = createBottomTabNavigator()

function Pill({ title, bot, room, agent, bots }: { title: string; bot?: Parameters<typeof Avatar>[0]['bot']; room?: Room; agent?: Agent; bots: Bot[] }) {
  const { p, dark } = useTheme()
  return (
    <View style={styles.pill}>
      {bot ? <Avatar bot={bot} dark={dark} size={24} ring={p.card} /> : room ? <RoomAvatar room={room} bots={bots} dark={dark} size={24} ring={p.card} /> : agent ? <FishLogo size={22} /> : null}
      <Text style={{ color: p.ink, fontSize: 14, lineHeight: 20, fontWeight: '500', marginLeft: bot || room || agent ? 8 : 0, flexShrink: 1 }} numberOfLines={1}>{title}</Text>
    </View>
  )
}

// The chat's own bar: a back button on the left, the Bot or group title in the middle
// as a pill (tap it for details), and the side chat on the right — the phone's version
// of the desktop's single title row.
const Header = memo(function Header({ title, bot, room, agent, bots = [], onBack, onPill, onSide, onSearch }: { title: string; bot?: Parameters<typeof Avatar>[0]['bot']; room?: Room; agent?: Agent; bots?: Bot[]; onBack: () => void; onPill?: () => void; onSide?: () => void; onSearch?: () => void }) {
  const { p } = useTheme()
  const { team, online } = useTeam()
  const pending = pendingCountOf(team) > 0
  const insets = useSafeAreaInsets()
  const reconnecting = team !== null && !online
  const rightCount = (onSearch !== undefined ? 1 : 0) + (onSide !== undefined ? 1 : 0)
  return (
    <View style={{ backgroundColor: p.main }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingTop: insets.top + 4, paddingBottom: 8, paddingHorizontal: 10 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Back')} onPress={onBack} hitSlop={8} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <ChevronLeftIcon size={20} color={p.ink2} />
          {pending ? <View style={{ position: 'absolute', top: 8, right: 8, width: 8, height: 8, borderRadius: 4, backgroundColor: p.accent }} /> : null}
        </Pressable>
        <View style={{ flex: 1, alignItems: 'center', minWidth: 0 }}>
          {title === '' ? null
            : bot === undefined && room === undefined && agent === undefined ? <Text style={[typeScale.headerTitle, { color: p.ink }]} numberOfLines={1}>{title}</Text>
              : onPill !== undefined ? <Pressable accessibilityRole="button" onPress={onPill} style={{ maxWidth: '100%' }}><Pill title={title} bot={bot} room={room} bots={bots} /></Pressable> : <Pill title={title} bot={bot} room={room} agent={agent} bots={bots} />}
        </View>
        {rightCount > 0 ? (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {onSearch !== undefined ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t('Search messages')} onPress={onSearch} hitSlop={6} style={{ width: rightCount > 1 ? 36 : 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                <SearchIcon size={18} color={p.ink2} />
              </Pressable>
            ) : null}
            {onSide !== undefined ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t('Side chat')} onPress={onSide} hitSlop={6} style={{ width: rightCount > 1 ? 36 : 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                <SideIcon size={20} color={p.ink2} />
              </Pressable>
            ) : null}
          </View>
        ) : <View style={{ width: 44 }} />}
      </View>
      {reconnecting ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingBottom: 6 }} accessibilityRole="alert">
          <ActivityIndicator size="small" color={p.ink3} />
          <Text style={[typeScale.caption, { color: p.ink3 }]}>{t('Reconnecting…')}</Text>
        </View>
      ) : null}
    </View>
  )
})

function ChatScreenB({ route, navigation }: any) {
  const { team, error, linked, call, computer } = useTeam()
  const { p } = useTheme()
  const params = route.params as ChatTarget | undefined
  useEffect(() => { if (linked === true && team === null && params !== undefined) prefetchChat(call, computer?.hostDeviceId ?? '', params) }, [linked, team === null])
  const fallback = team?.bots?.find(b => b.id === team?.mainBotId) ?? team?.bots?.[0]
  const kind = params?.kind ?? 'bot'
  const id = params?.id ?? fallback?.id ?? ''
  const bot = kind === 'bot' ? (team?.bots?.find(b => b.id === id) ?? team?.bots?.find(b => b.sessionId === id)) : undefined
  const room = kind === 'room' ? (team?.rooms?.find(r => r.id === id) ?? team?.rooms?.find(r => r.sessionId === id)) : undefined
  const agent: Agent | undefined = kind === 'agent' ? team?.agents?.find(a => a.id === id) ?? { id, name: 'DSH Agent', sessions: [] } : undefined
  const missing = team !== null && params !== undefined && ((kind === 'bot' && bot === undefined) || (kind === 'room' && room === undefined))
  useEffect(() => { if (missing) navigation.setParams({ kind: 'bot', id: fallback?.id }) }, [missing])
  const [searchOpen, setSearchOpen] = useState(false)
  const chatKey = `${computer?.hostDeviceId ?? ''}:${kind}:${bot?.id ?? room?.id ?? agent?.id ?? id}`
  useEffect(() => { setSearchOpen(false) }, [chatKey])
  const onBack = useCallback(() => navigation.goBack(), [navigation])
  const onSearch = useCallback(() => setSearchOpen(open => !open), [])
  const onPill = useMemo(() => (
    agent !== undefined ? undefined : () => {
      if (bot) navigation.navigate('BotDetails', { botId: bot.id })
      else if (room) navigation.navigate('GroupDetails', { roomId: room.id })
    }
  ), [agent, bot, room, navigation])
  const onSide = useMemo(() => (
    bot !== undefined && bot.sessionId !== undefined
      ? () => navigation.navigate('Side', { bot, sessionId: bot.sessionId })
      : undefined
  ), [bot, navigation])
  const onMissing = useCallback(() => { navigation.setParams({ kind: 'bot', id: fallback?.id }) }, [navigation, fallback?.id])
  const bots = team?.bots ?? []
  const header = useMemo(() => (
    <Header title={bot?.name ?? room?.name ?? agent?.name ?? ''} bot={bot} room={room} agent={agent} bots={bots} onBack={onBack} onPill={onPill} onSide={onSide} onSearch={team !== null ? onSearch : undefined} />
  ), [bot, room, agent, bots, onBack, onPill, onSide, team !== null, onSearch])
  if (team === null) return (
    <View style={{ flex: 1, backgroundColor: p.main }}>
      {header}
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 }}>
        <ActivityIndicator color={p.accent} />
        <Text style={[typeScale.caption, { color: p.ink3, textAlign: 'center' }]}>{error ?? t('Connecting…')}</Text>
      </View>
    </View>
  )
  return <ChatView key={chatKey} bot={bot} room={room} agent={agent} header={header} onMissing={onMissing} searchOpen={searchOpen} onSearchOpenChange={setSearchOpen} />
}

function NeedsSheet({ navigation }: any) {
  return (
    <Sheet>
      <SheetHeader title={t('Needs you')} right={{ label: t('Done'), onPress: () => navigation.goBack(), strong: true }} />
      <NeedsYou onOpen={target => openChat(navigation, target)} />
    </Sheet>
  )
}

// Settings is a sheet with its own pages: they open inside it, and Done takes the
// whole sheet down to whatever was underneath. A caller may ask for one page
// directly (the Me tab's rows do).
const SettingsStack = createNativeStackNavigator()
function SettingsHome({ navigation }: any) {
  return (
    <View style={{ flex: 1 }}>
      <SheetHeader title={t('Settings')} right={{ label: t('Done'), onPress: () => navigation.getParent()?.goBack(), strong: true }} />
      <Settings navigation={navigation} />
    </View>
  )
}
function SettingsSheet({ route }: any) {
  const { p } = useTheme()
  const initial = String(route?.params?.screen ?? 'SettingsHome')
  return (
    <Sheet>
      <SettingsStack.Navigator initialRouteName={initial} screenOptions={{ headerShown: false, freezeOnBlur: true, contentStyle: { backgroundColor: p.main }, animation: PUSH }}>
        <SettingsStack.Screen name="SettingsHome" component={SettingsHome} />
        <SettingsStack.Screen name="Computers" component={Computers} />
        <SettingsStack.Screen name="Secrets" component={Secrets} />
        <SettingsStack.Screen name="Providers" component={Providers} />
        <SettingsStack.Screen name="Connectors" component={Connectors} />
        <SettingsStack.Screen name="Capabilities" component={Capabilities} />
        <SettingsStack.Screen name="TeamUsage" component={TeamUsage} />
        <SettingsStack.Screen name="Location" component={Location} />
        <SettingsStack.Screen name="Updates" component={Updates} />
        <SettingsStack.Screen name="About" component={About} />
        <SettingsStack.Screen name="Folder" component={Folder} />
      </SettingsStack.Navigator>
    </Sheet>
  )
}

const NOTICE_BANNER_KINDS = new Set(['question', 'approval', 'message', 'group', 'done'])

function NoticeBanner() {
  const { p } = useTheme()
  const { team, onFeed } = useTeam()
  const navigation = useNavigation<NavigationProp<ParamListBase>>()
  const insets = useSafeAreaInsets()
  const [notice, setNotice] = useState<{ text: string; target: ChatTarget; seq: number } | null>(null)
  const banners = useRef(true)
  const fallbackRef = useRef<string | undefined>(undefined)
  fallbackRef.current = (team?.bots?.find(b => b.id === team?.mainBotId) ?? team?.bots?.[0])?.id
  useEffect(() => {
    const read = () => void readPrefs().then(prefs => { banners.current = prefs.banners !== 'off' })
    read()
    return onPrefsChange(read)
  }, [])
  useEffect(() => {
    if (onFeed === undefined) return
    let seq = 0
    return onFeed((event, data) => {
      if (event !== 'notice' || !NOTICE_BANNER_KINDS.has(String(data?.kind ?? '')) || !banners.current) return
      const target: ChatTarget = data.roomId !== undefined && data.roomId !== null ? { kind: 'room', id: data.roomId } : { kind: 'bot', id: data.botId ?? '' }
      if (!target.id) return
      const active = activeChatTarget(navigation.getState(), fallbackRef.current)
      if (active?.kind === target.kind && active.id === target.id) return
      const body = typeof data.text === 'string' && data.text.length > 0 ? data.text : data.kind === 'done' ? t('Finished') : t('New reply')
      const head = data.title ?? data.name
      const text = head !== undefined && head !== '' ? `${head}：${body}` : body
      const mine = ++seq
      setNotice({ text, target, seq: mine })
      setTimeout(() => setNotice(current => (current?.seq === mine ? null : current)), 8000)
    })
  }, [onFeed, navigation])
  if (notice === null) return null
  return (
    <Pressable accessibilityRole="button" onPress={() => { openChat(navigation, notice.target); setNotice(null) }}
      style={[{ position: 'absolute', top: insets.top + 8, left: 12, right: 12, zIndex: 10, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: p.card, borderColor: p.accent, borderWidth: 1 }, shadow(2)]}>
      <Text style={[typeScale.small, { color: p.ink }]} numberOfLines={2}>{notice.text}</Text>
    </Pressable>
  )
}

function TabsScreen({ navigation }: any) {
  const { p } = useTheme()
  const { team, computer } = useTeam()
  const insets = useSafeAreaInsets()
  const hostId = computer?.hostDeviceId ?? ''
  const seen = useSyncExternalStore(subscribeSeen, seenVersion)
  const botsBadge = useMemo(() => {
    const pending = pendingCountOf(team)
    let unread = 0
    if (hostId !== '') {
      for (const bot of team?.bots ?? []) {
        if (bot.hidden !== true && isUnread(hostId, bot.id, bot.lastAt, false)) unread += 1
      }
      for (const room of team?.rooms ?? []) {
        if (room.hidden !== true && isUnread(hostId, room.id, room.lastAt, false)) unread += 1
      }
    }
    return pending + unread
  }, [team, hostId, seen])
  const nav: TabNav = useMemo(() => ({
    openChat: target => navigation.navigate('Chat', target),
    openSheet: name => navigation.navigate(name),
    openScreen: (name, params) => navigation.navigate(name, params),
    openPanel: panel => navigation.navigate('Panel', { panel, panelId: panel.id, title: panel.label }),
  }), [navigation])
  return (
    <TabNavCtx.Provider value={nav}>
      <Tab.Navigator
        tabBar={(tabBarProps) => (
          <View>
            <TtsBar compact />
            <MiniPlayerBar
              onOpen={() => navigation.navigate('Panel', {
                panel: { id: 'music', label: '音乐', desc: '', icon: 'music', tint: '#ec4899', apiVersion: 1, minNativeVersion: 1 },
                panelId: 'music',
                title: '音乐',
              })}
            />
            <BottomTabBar {...tabBarProps} />
          </View>
        )}
        screenOptions={({ route }) => ({
          headerShown: false,
          freezeOnBlur: true,
          tabBarActiveTintColor: p.accent,
          tabBarInactiveTintColor: p.ink3,
          tabBarStyle: { backgroundColor: p.card, borderTopColor: p.line, borderTopWidth: StyleSheet.hairlineWidth, height: 54 + insets.bottom, paddingBottom: insets.bottom, paddingTop: 6 },
          tabBarLabelStyle: { fontSize: 11, fontWeight: '500', marginTop: 1 },
          tabBarBadgeStyle: { backgroundColor: p.accent, color: p.accentInk, fontSize: 10, fontWeight: '600', minWidth: 18, height: 18, lineHeight: 17 },
          tabBarIcon: ({ color }) => route.name === 'Bots' ? <PeopleIcon size={22} color={color} />
            : route.name === 'Discover' ? <CompassIcon size={22} color={color} />
              : <PersonIcon size={22} color={color} />,
        })}>
        <Tab.Screen name="Bots" component={BotsTab} options={{ title: t('Messages'), tabBarBadge: botsBadge > 0 ? (botsBadge > 99 ? '99+' : botsBadge) : undefined }} />
        <Tab.Screen name="Discover" component={DiscoverTab} options={{ title: t('Discover') }} />
        <Tab.Screen name="Mine" component={MineTab} options={{ title: t('Me') }} />
      </Tab.Navigator>
    </TabNavCtx.Provider>
  )
}

function BotBrowserScreen({ route, navigation }: any) {
  return <BotBrowser bot={route.params.bot} navigation={navigation} />
}

function SideScreen({ route, navigation }: any) {
  return <Side bot={route.params.bot} sessionId={route.params.sessionId} navigation={navigation} />
}

const PUSH = Platform.OS === 'android' ? 'ios_from_right' as const : 'default' as const
const RISE = Platform.OS === 'android' ? 'slide_from_bottom' as const : 'default' as const

interface ShellDeepLinkProps {
  navReady?: boolean
  pendingLink?: { target: ChatDeepLink; nonce: number } | null
  onConsumeLink?: (nonce: number) => void
}

function DeepLinkHandler({ navReady, pendingLink, onConsumeLink }: ShellDeepLinkProps) {
  const { team, computer } = useTeam()
  const navigation = useNavigation<NavigationProp<ParamListBase>>()
  useEffect(() => {
    if (navReady !== true || pendingLink == null) return
    const targetHost = pendingLink.target.host
    if (targetHost !== undefined && computer?.hostDeviceId !== targetHost) return
    const resolved = resolveChatDeepLink(pendingLink.target, team)
    if (resolved === undefined) return
    if (resolved !== null) openChat(navigation, resolved)
    onConsumeLink?.(pendingLink.nonce)
  }, [navReady, pendingLink, team, computer?.hostDeviceId, navigation, onConsumeLink])
  return null
}

function Inner({ navReady, pendingLink, onConsumeLink }: ShellDeepLinkProps) {
  const { p } = useTheme()
  return (
    <View style={{ flex: 1 }}>
      <DeepLinkHandler navReady={navReady} pendingLink={pendingLink} onConsumeLink={onConsumeLink} />
      <NoticeBanner />
      <Stack.Navigator initialRouteName="Tabs" screenOptions={{ headerShown: false, freezeOnBlur: true, animation: PUSH, contentStyle: { backgroundColor: p.main } }}>
        <Stack.Screen name="Tabs" component={TabsScreen} />
        <Stack.Screen name="Chat" component={ChatScreenB} />
        <Stack.Screen name="Panel" component={PanelScreen} />
        <Stack.Screen name="BotDetails" component={BotDetails} />
        <Stack.Screen name="BotEdit" component={BotEdit} />
        <Stack.Screen name="GroupDetails" component={GroupDetails} />
        <Stack.Screen name="GroupSettings" component={GroupSettings} />
        <Stack.Screen name="Memory" component={Memory} />
        <Stack.Screen name="Schedules" component={Schedules} />
        <Stack.Screen name="Folder" component={Folder} />
        <Stack.Screen name="Usage" component={Usage} />
        <Stack.Screen name="BotBrowser" component={BotBrowserScreen} />
        <Stack.Screen name="Side" component={SideScreen} />
        <Stack.Group screenOptions={{ presentation: 'modal', animation: RISE }}>
          <Stack.Screen name="Settings" component={SettingsSheet} />
          <Stack.Screen name="Needs" component={NeedsSheet} />
          <Stack.Screen name="NewBot" component={NewBot} />
          <Stack.Screen name="NewGroup" component={NewGroup} />
        </Stack.Group>
      </Stack.Navigator>
    </View>
  )
}

export default function ShellB(props: ShellDeepLinkProps) {
  return (
    <ErrorBoundary>
      <Inner {...props} />
    </ErrorBoundary>
  )
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', height: 40, borderRadius: 20, paddingHorizontal: 8, maxWidth: '100%' },
})
