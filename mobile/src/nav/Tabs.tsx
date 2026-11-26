import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { ActivityIndicator, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useIsFocused } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTeam } from '../team/context.tsx'
import { t } from '../ui/i18n.ts'
import { radius, type as typeScale, useTheme } from '../ui/tokens.ts'
import { ChevronRightIcon, FishLogo, PeopleIcon, PlusIcon, RefreshIcon, SearchIcon } from '../ui/icons.tsx'
import { TeamList, type ChatTarget } from '../screens/TeamList.tsx'
import { pendingCountOf } from './pending.ts'
import { fetchDynamicPanels, readCachedPanels, type Panel } from './panels.ts'
import { PanelMark } from './panel-mark.tsx'
import type { Agent } from '../connection.ts'

// A tab's own title bar: the title on the left, the screen's actions on the right.
// The chat uses the pill header instead, as the desktop does.
export function TabHeader({ title, status, right }: { title: string; status?: { online: boolean; label: string }; right?: React.ReactNode }) {
  const { p } = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <View style={{ paddingTop: insets.top + 8, paddingBottom: 10, paddingHorizontal: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 38 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}>
          <Text style={{ color: p.ink, fontSize: 24, fontWeight: '700', letterSpacing: -0.3 }} numberOfLines={1}>{title}</Text>
          {status !== undefined ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12, backgroundColor: p.card, borderWidth: StyleSheet.hairlineWidth, borderColor: p.line }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: status.online ? p.green : p.ink3 }} />
              <Text style={{ fontSize: 11, lineHeight: 14, color: p.ink2, maxWidth: 110 }} numberOfLines={1}>{status.label}</Text>
            </View>
          ) : null}
        </View>
        {right}
      </View>
    </View>
  )
}

function RoundButton({ label, onPress, children }: { label: string; onPress: () => void; children: React.ReactNode }) {
  const { p } = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6}
      style={({ pressed }) => [styles.round, { borderColor: p.line, backgroundColor: pressed ? p.active : p.card }]}>
      {children}
    </Pressable>
  )
}

export interface TabNav {
  openChat: (target: ChatTarget) => void
  openSheet: (name: 'Needs') => void
  openScreen: (name: string, params?: Record<string, unknown>) => void
  openPanel: (panel: Panel) => void
}

const noopTabNav: TabNav = { openChat: () => {}, openSheet: () => {}, openScreen: () => {}, openPanel: () => {} }
export const TabNavCtx = createContext<TabNav>(noopTabNav)

// 消息: the team, laid out cleanly with Option A grouped cards.
export function BotsTab({ nav: navProp }: { nav?: TabNav }) {
  const ctxNav = useContext(TabNavCtx)
  const nav = navProp ?? ctxNav
  const { p, dark } = useTheme()
  const { team, call, hello, refresh, online, computer } = useTeam()
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const [newOpen, setNewOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [newError, setNewError] = useState<string | null>(null)
  const pending = pendingCountOf(team)
  const canAddAgent = hello?.capabilities?.includes('agents') === true && (team?.agents ?? []).length === 0
  const canvas = dark ? p.main : p.sidebar
  const close = () => { setNewOpen(false); setNewError(null) }
  const create = (screen: 'NewBot' | 'NewGroup') => { close(); nav.openScreen(screen) }
  const addAgent = async () => {
    setAdding(true)
    setNewError(null)
    try {
      const agent = await call('add-agent') as Agent
      close()
      refresh?.()
      nav.openChat({ kind: 'agent', id: agent.id })
    } catch (failure) {
      setNewError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setAdding(false)
    }
  }
  const statusBadge = team !== null ? { online, label: online ? (computer?.name || t('Connected')) : t('Reconnecting…') } : undefined
  return (
    <View style={{ flex: 1, backgroundColor: canvas }}>
      <TabHeader title={t('Messages')} status={statusBadge} right={<>
        <RoundButton label={t('Search')} onPress={() => setSearching(on => { if (on) setQuery(''); return !on })}><SearchIcon size={16} color={p.ink2} /></RoundButton>
        <RoundButton label={t('New')} onPress={() => setNewOpen(true)}><PlusIcon size={16} color={p.ink2} /></RoundButton>
      </>} />
      {searching ? (
        <View style={[styles.search, { backgroundColor: p.card, borderColor: p.line }]}>
          <SearchIcon size={15} color={p.ink3} />
          <TextInput value={query} onChangeText={setQuery} placeholder={t('Search the team')} placeholderTextColor={p.ink3} autoFocus
            style={{ flex: 1, fontSize: 15, paddingVertical: 4, color: p.ink }} autoCapitalize="none" autoCorrect={false} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <TeamList onOpen={nav.openChat} onOpenNeeds={() => nav.openSheet('Needs')} pendingCount={pending} query={searching ? query : ''} />
      </View>
      {newOpen ? (
        <Modal visible transparent animationType="fade" onRequestClose={close}>
          <Pressable style={styles.sheetScrim} onPress={close} accessibilityLabel={t('Close')}>
            <View style={[styles.newSheet, { backgroundColor: p.card, borderColor: p.line }]}>
              <Pressable accessibilityRole="button" onPress={() => create('NewBot')} style={({ pressed }) => [styles.newRow, pressed && { backgroundColor: p.hover }]}>
                <View style={[styles.newIcon, { backgroundColor: p.hover }]}><PlusIcon size={18} color={p.ink} /></View>
                <Text style={[typeScale.settingsRow, { color: p.ink }]}>{t('Create new Bot')}</Text>
              </Pressable>
              <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line, marginLeft: 64 }} />
              <Pressable accessibilityRole="button" onPress={() => create('NewGroup')} style={({ pressed }) => [styles.newRow, pressed && { backgroundColor: p.hover }]}>
                <View style={[styles.newIcon, { backgroundColor: p.hover }]}><PeopleIcon size={18} color={p.ink} /></View>
                <Text style={[typeScale.settingsRow, { color: p.ink }]}>{t('Create group chat')}</Text>
              </Pressable>
              {canAddAgent ? <>
                <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line, marginLeft: 64 }} />
                <Pressable accessibilityRole="button" accessibilityState={{ busy: adding }} disabled={adding} onPress={() => void addAgent()} style={({ pressed }) => [styles.newRow, pressed && { backgroundColor: p.hover }]}>
                  <View style={[styles.newIcon, { backgroundColor: p.hover }]}><FishLogo size={20} /></View>
                  <Text style={[typeScale.settingsRow, { color: p.ink, flex: 1 }]}>{t('Add DSH Agent')}</Text>
                </Pressable>
              </> : null}
              {newError !== null ? <Text style={[typeScale.small, { color: p.danger, paddingHorizontal: 16, paddingBottom: 12 }]} accessibilityRole="alert">{newError}</Text> : null}
            </View>
          </Pressable>
        </Modal>
      ) : null}
    </View>
  )
}

export function DiscoverTab({ nav: navProp }: { nav?: TabNav }) {
  const ctxNav = useContext(TabNavCtx)
  const nav = navProp ?? ctxNav
  const { p, dark } = useTheme()
  const { computer, identity, online } = useTeam()
  const focused = useIsFocused()
  const [panels, setPanels] = useState<Panel[]>([])
  const [loaded, setLoaded] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Hydrate cached plugin list immediately per paired host so switching tabs never flickers.
  useEffect(() => {
    let alive = true
    setLoaded(false)
    setError(null)
    void readCachedPanels(computer?.hostDeviceId).then(cached => {
      if (!alive) return
      setPanels(cached)
      if (cached.length > 0) setLoaded(true)
    })
    return () => { alive = false }
  }, [computer?.hostDeviceId])

  const sync = useCallback(async (manual = false) => {
    if (!computer || !identity) {
      setLoaded(true)
      return
    }
    if (manual) setSyncing(true)
    setError(null)
    try {
      const next = await fetchDynamicPanels(computer, identity)
      setPanels(next)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setLoaded(true)
      setSyncing(false)
    }
  }, [computer, identity])

  useEffect(() => {
    if (focused) void sync(false)
  }, [focused, sync])

  const statusBadge = {
    online: online && error === null,
    label: syncing ? t('Syncing…') : `${panels.length} ${t('plugins')}`,
  }

  return (
    <View style={{ flex: 1, backgroundColor: dark ? p.main : p.sidebar }}>
      <TabHeader
        title={t('Discover')}
        status={loaded ? statusBadge : undefined}
        right={
          <RoundButton label={t('Refresh')} onPress={() => void sync(true)}>
            <RefreshIcon size={16} color={p.ink2} />
          </RoundButton>
        }
      />
      <ScrollView
        contentContainerStyle={{ padding: 14, paddingTop: 4, paddingBottom: 24, flexGrow: 1 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={syncing} onRefresh={() => void sync(true)} tintColor={p.accent} colors={[p.accent]} />}
      >
        {error !== null && panels.length > 0 ? (
          <Pressable accessibilityRole="button" onPress={() => void sync(true)}
            style={[styles.noticeBar, { backgroundColor: p.card, borderColor: p.line }]}>
            <Text style={[typeScale.small, { color: p.danger, flex: 1 }]} numberOfLines={2}>{t('Sync failed')}: {error}</Text>
            <Text style={[typeScale.small, { color: p.accent, fontWeight: '600' }]}>{t('Retry')}</Text>
          </Pressable>
        ) : null}

        {!loaded && panels.length === 0 ? (
          <View style={styles.emptyBox}>
            <ActivityIndicator color={p.accent} />
            <Text style={[typeScale.small, { color: p.ink3, marginTop: 10 }]}>{t('Syncing plugins…')}</Text>
          </View>
        ) : panels.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={[typeScale.rowName, { color: p.ink, fontWeight: '600', textAlign: 'center' }]}>
              {error !== null ? t('Failed to load plugins') : t('No plugins available')}
            </Text>
            <Text style={[typeScale.small, { color: p.ink3, textAlign: 'center', marginTop: 6 }]}>
              {error !== null ? error : t('Install panel plugins in DSH on your computer, then pull down to refresh.')}
            </Text>
            <Pressable accessibilityRole="button" onPress={() => void sync(true)}
              style={({ pressed }) => [styles.emptyBtn, { backgroundColor: p.accent, opacity: pressed ? 0.85 : 1 }]}>
              <Text style={[typeScale.small, { color: p.accentInk, fontWeight: '600' }]}>{t('Refresh')}</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.grid}>
            {panels.map(panel => (
              <Pressable key={panel.id} accessibilityRole="button" accessibilityLabel={panel.label}
                onPress={() => nav.openPanel(panel)}
                style={({ pressed }) => [styles.card, { backgroundColor: pressed ? p.hover : p.card, borderColor: p.line }]}>
                <View style={[styles.cardMark, { backgroundColor: `${panel.tint}1f` }]}>
                  <PanelMark kind={panel.icon} size={24} color={panel.tint} />
                </View>
                <Text style={[typeScale.rowName, { color: p.ink, fontWeight: '600' }]} numberOfLines={1}>{panel.label}</Text>
                {panel.desc !== '' ? (
                  <Text style={[typeScale.small, { color: p.ink2, marginTop: 3 }]} numberOfLines={2}>{panel.desc}</Text>
                ) : null}
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  )
}

export function MineTab({ nav: navProp }: { nav?: TabNav }) {
  const ctxNav = useContext(TabNavCtx)
  const nav = navProp ?? ctxNav
  const { p, dark } = useTheme()
  const { computer, team, online } = useTeam()
  const rows: { label: string; value?: string; open: () => void }[] = [
    { label: t('Usage'), open: () => nav.openScreen('Settings', { screen: 'TeamUsage', initial: false }) },
    { label: t('Models'), open: () => nav.openScreen('Settings', { screen: 'Providers', initial: false }) },
    { label: t('Connectors'), open: () => nav.openScreen('Settings', { screen: 'Connectors', initial: false }) },
    { label: t('Secrets'), open: () => nav.openScreen('Settings', { screen: 'Secrets', initial: false }) },
    { label: t('Settings'), open: () => nav.openScreen('Settings') },
  ]
  return (
    <View style={{ flex: 1, backgroundColor: dark ? p.main : p.sidebar }}>
      <TabHeader title={t('Me')} />
      <ScrollView contentContainerStyle={{ paddingTop: 4, paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        <View style={[styles.account, { backgroundColor: p.card, borderColor: p.line }]}>
          <View style={[styles.accountMark, { backgroundColor: p.hover }]}><FishLogo size={26} /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[typeScale.rowName, { color: p.ink, fontWeight: '600' }]} numberOfLines={1}>{computer?.name ?? 'DS Bot'}</Text>
            <Text style={[typeScale.small, { color: p.ink3, marginTop: 2 }]} numberOfLines={1}>
              {online ? t('Connected') : t('Disconnected')} · {(team?.bots ?? []).length} {t('Bots')}
            </Text>
          </View>
        </View>
        <View style={[styles.mineGroup, { backgroundColor: p.card, borderColor: p.line }]}>
          {rows.map((row, index) => (
            <View key={row.label}>
              {index > 0 ? <View style={[styles.divider, { backgroundColor: p.line }]} /> : null}
              <Pressable accessibilityRole="button" onPress={row.open}
                style={({ pressed }) => [styles.row, { backgroundColor: pressed ? p.hover : 'transparent' }]}>
                <Text style={[typeScale.settingsRow, { color: p.ink, flex: 1 }]}>{row.label}</Text>
                {row.value !== undefined ? <Text style={[typeScale.small, { color: p.ink3 }]}>{row.value}</Text> : null}
                <ChevronRightIcon size={16} color={p.ink3} />
              </Pressable>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  round: { width: 34, height: 34, borderRadius: 17, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 14, marginBottom: 10, paddingHorizontal: 12, height: 38, borderRadius: radius.input, borderWidth: StyleSheet.hairlineWidth },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: { width: '48%', flexGrow: 1, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 16, minHeight: 118 },
  cardMark: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  noticeBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, marginBottom: 12 },
  emptyBox: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, paddingVertical: 64 },
  emptyBtn: { marginTop: 16, paddingHorizontal: 20, paddingVertical: 9, borderRadius: 10 },
  account: { flexDirection: 'row', alignItems: 'center', gap: 14, marginHorizontal: 14, marginBottom: 14, padding: 16, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
  accountMark: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  mineGroup: { marginHorizontal: 14, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 50, gap: 10 },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 16 },
  sheetScrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.32)', justifyContent: 'flex-end', paddingBottom: 24 },
  newSheet: { marginHorizontal: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  newRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 16 },
  newIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
})
