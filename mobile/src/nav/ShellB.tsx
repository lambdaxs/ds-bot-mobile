import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { useNavigation, type NavigationProp, type ParamListBase } from '@react-navigation/native'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { onPrefsChange, readPrefs } from '../store.ts'
import { useTeam } from '../team/context.tsx'
import { ErrorBoundary } from '../ui/error-boundary.tsx'
import { t } from '../ui/i18n.ts'
import { shadow, type as typeScale, useTheme } from '../ui/tokens.ts'
import { Avatar, RoomAvatar } from '../ui/marks.tsx'
import { ChevronLeftIcon, CompassIcon, FishLogo, PeopleIcon, PersonIcon, SideIcon } from '../ui/icons.tsx'
import { ChatView, prefetchChat } from '../screens/Chat.tsx'
import { NeedsYou } from '../screens/NeedsYou.tsx'
import { Settings } from '../screens/Settings.tsx'
import { PanelScreen } from '../screens/Panel.tsx'
import { BotsTab, DiscoverTab, MineTab, type TabNav } from './Tabs.tsx'
import { BotDetails, BotEdit, NewBot, NewGroup, GroupDetails, GroupSettings, Memory, Schedules, Folder, Usage, Computers, Secrets } from '../screens/manage.tsx'
import { Providers, Connectors, Capabilities, TeamUsage, Location, Updates, About } from '../screens/settings-pages.tsx'
import { Side } from '../screens/side.tsx'
import { BotBrowser } from '../screens/manage.tsx'
import type { Agent, Bot, Room } from '../connection.ts'
import { pendingCountOf } from './pending.ts'
import { activeChatTarget, openChat } from './open-chat.ts'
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
function Header({ title, bot, room, agent, bots = [], onBack, onPill, onSide }: { title: string; bot?: Parameters<typeof Avatar>[0]['bot']; room?: Room; agent?: Agent; bots?: Bot[]; onBack: () => void; onPill?: () => void; onSide?: () => void }) {
  const { p } = useTheme()
  const { team, online } = useTeam()
  const pending = pendingCountOf(team) > 0
  const insets = useSafeAreaInsets()
  const reconnecting = team !== null && !online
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
        {onSide !== undefined ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t('Side chat')} onPress={onSide} hitSlop={8} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <SideIcon size={20} color={p.ink2} />
          </Pressable>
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
}

function ChatScreenB({ route, navigation }: any) {
  const { team, error, linked, call, computer } = useTeam()
  const { p } = useTheme()
  const params = route.params as ChatTarget | undefined
  useEffect(() => { if (linked === true && team === null && params !== undefined) prefetchChat(call, computer?.hostDeviceId ?? '', params) }, [linked, team === null])
  const fallback = team?.bots?.find(b => b.id === team?.mainBotId) ?? team?.bots?.[0]
  const kind = params?.kind ?? 'bot'
  const id = params?.id ?? fallback?.id ?? ''
  const bot = kind === 'bot' ? team?.bots?.find(b => b.id === id) : undefined
  const room = kind === 'room' ? team?.rooms?.find(r => r.id === id) : undefined
  const agent: Agent | undefined = kind === 'agent' ? team?.agents?.find(a => a.id === id) ?? { id, name: 'DSH Agent', sessions: [] } : undefined
  const missing = team !== null && params !== undefined && ((kind === 'bot' && bot === undefined) || (kind === 'room' && room === undefined))
  useEffect(() => { if (missing) navigation.setParams({ kind: 'bot', id: fallback?.id }) }, [missing])
  const header = <Header title={bot?.name ?? room?.name ?? agent?.name ?? ''} bot={bot} room={room} agent={agent} bots={team?.bots ?? []} onBack={() => navigation.goBack()} onPill={agent !== undefined ? undefined : () => { if (bot) navigation.navigate('BotDetails', { botId: bot.id }); else if (room) navigation.navigate('GroupDetails', { roomId: room.id }) }} onSide={bot !== undefined && bot.sessionId !== undefined ? () => navigation.navigate('Side', { bot, sessionId: bot.sessionId }) : undefined} />
  if (team === null) return (
    <View style={{ flex: 1, backgroundColor: p.main }}>
      {header}
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 }}>
        <ActivityIndicator color={p.accent} />
        <Text style={[typeScale.caption, { color: p.ink3, textAlign: 'center' }]}>{error ?? t('Connecting…')}</Text>
      </View>
    </View>
  )
  const onMissing = () => { navigation.setParams({ kind: 'bot', id: fallback?.id }) }
  return <ChatView key={`${computer?.hostDeviceId ?? ''}:${kind}:${id}`} bot={bot} room={room} agent={agent} header={header} onMissing={onMissing} />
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
      <SettingsStack.Navigator initialRouteName={initial} screenOptions={{ headerShown: false, contentStyle: { backgroundColor: p.main }, animation: Platform.OS === 'android' ? 'slide_from_right' : 'default' }}>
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
  const insets = useSafeAreaInsets()
  const nav: TabNav = useMemo(() => ({
    openChat: target => navigation.navigate('Chat', target),
    openSheet: name => navigation.navigate(name),
    openScreen: (name, params) => navigation.navigate(name, params),
    openPanel: (id, title) => navigation.navigate('Panel', { panelId: id, title }),
  }), [navigation])
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: p.accent,
        tabBarInactiveTintColor: p.ink3,
        tabBarStyle: { backgroundColor: p.main, borderTopColor: p.line, borderTopWidth: StyleSheet.hairlineWidth, height: 52 + insets.bottom, paddingBottom: insets.bottom, paddingTop: 5 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '500', marginTop: 1 },
        tabBarIcon: ({ color }) => route.name === 'Bots' ? <PeopleIcon size={22} color={color} />
          : route.name === 'Discover' ? <CompassIcon size={22} color={color} />
            : <PersonIcon size={22} color={color} />,
      })}>
      <Tab.Screen name="Bots" options={{ title: '机器人' }}>{() => <BotsTab nav={nav} />}</Tab.Screen>
      <Tab.Screen name="Discover" options={{ title: '发现' }}>{() => <DiscoverTab nav={nav} />}</Tab.Screen>
      <Tab.Screen name="Mine" options={{ title: '我的' }}>{() => <MineTab nav={nav} />}</Tab.Screen>
    </Tab.Navigator>
  )
}

const PUSH = Platform.OS === 'android' ? 'slide_from_right' as const : 'default' as const
const RISE = Platform.OS === 'android' ? 'slide_from_bottom' as const : 'default' as const

function Inner() {
  const { p } = useTheme()
  return (
    <View style={{ flex: 1 }}>
      <NoticeBanner />
      <Stack.Navigator initialRouteName="Tabs" screenOptions={{ headerShown: false, animation: PUSH, contentStyle: { backgroundColor: p.main } }}>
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
        <Stack.Screen name="BotBrowser">{({ route, navigation }: any) => <BotBrowser bot={route.params.bot} navigation={navigation} />}</Stack.Screen>
        <Stack.Screen name="Side">{({ route, navigation }: any) => <Side bot={route.params.bot} sessionId={route.params.sessionId} navigation={navigation} />}</Stack.Screen>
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

export default function ShellB() {
  const { p } = useTheme()
  return (
    <ErrorBoundary>
      <Inner />
    </ErrorBoundary>
  )
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', height: 40, borderRadius: 20, paddingHorizontal: 8, maxWidth: '100%' },
})
