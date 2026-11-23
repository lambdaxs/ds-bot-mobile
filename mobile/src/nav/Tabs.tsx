import { useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTeam } from '../team/context.tsx'
import { t } from '../ui/i18n.ts'
import { radius, type as typeScale, useTheme } from '../ui/tokens.ts'
import { ChevronRightIcon, FishLogo, PeopleIcon, PlusIcon, SearchIcon } from '../ui/icons.tsx'
import { TeamList, type ChatTarget } from '../screens/TeamList.tsx'
import { pendingCountOf } from './pending.ts'
import { PANELS } from './panels.ts'
import { PanelMark } from './panel-mark.tsx'
import type { Agent } from '../connection.ts'

// A tab's own title bar: the title on the left, the screen's actions on the right.
// The chat uses the pill header instead, as the desktop does.
export function TabHeader({ title, right }: { title: string; right?: React.ReactNode }) {
  const { p } = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <View style={{ paddingTop: insets.top + 6, paddingBottom: 8, paddingHorizontal: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36 }}>
        <Text style={{ color: p.ink, fontSize: 22, fontWeight: '700', flex: 1 }} numberOfLines={1}>{title}</Text>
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
  openPanel: (id: string, title: string) => void
}

// 机器人: the team, laid out like the desktop sidebar.
export function BotsTab({ nav }: { nav: TabNav }) {
  const { p } = useTheme()
  const { team, call, hello, refresh } = useTeam()
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const [newOpen, setNewOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [newError, setNewError] = useState<string | null>(null)
  const pending = pendingCountOf(team)
  const canAddAgent = hello?.capabilities?.includes('agents') === true && (team?.agents ?? []).length === 0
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
  return (
    <View style={{ flex: 1, backgroundColor: p.main }}>
      <TabHeader title="机器人" right={<>
        <RoundButton label={t('Search')} onPress={() => setSearching(on => !on)}><SearchIcon size={16} color={p.ink2} /></RoundButton>
        <RoundButton label={t('New')} onPress={() => setNewOpen(true)}><PlusIcon size={16} color={p.ink2} /></RoundButton>
      </>} />
      {searching ? (
        <View style={[styles.search, { backgroundColor: p.hover }]}>
          <SearchIcon size={15} color={p.ink3} />
          <TextInput value={query} onChangeText={setQuery} placeholder={t('Search the team')} placeholderTextColor={p.ink3} autoFocus
            style={{ flex: 1, fontSize: 15, paddingVertical: 4, color: p.ink }} autoCapitalize="none" autoCorrect={false} />
        </View>
      ) : null}
      {pending > 0 ? (
        <Pressable accessibilityRole="button" onPress={() => nav.openSheet('Needs')}
          style={({ pressed }) => [styles.needsRow, { backgroundColor: pressed ? p.hover : 'transparent' }]}>
          <Text style={[typeScale.rowName, { color: p.accent, flex: 1 }]}>{t('Needs you')}</Text>
          <View style={[styles.badge, { backgroundColor: p.accent }]}><Text style={{ color: p.accentInk, fontSize: 12, fontWeight: '600' }}>{pending}</Text></View>
        </Pressable>
      ) : null}
      <View style={{ flex: 1 }}>
        <TeamList onOpen={nav.openChat} query={searching ? query : ''} />
      </View>
      <Modal visible={newOpen} transparent animationType="fade" onRequestClose={close}>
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
    </View>
  )
}

export function DiscoverTab({ nav }: { nav: TabNav }) {
  const { p } = useTheme()
  return (
    <View style={{ flex: 1, backgroundColor: p.main }}>
      <TabHeader title="发现" />
      <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        <View style={styles.grid}>
          {PANELS.map(panel => (
            <Pressable key={panel.id} accessibilityRole="button" accessibilityLabel={panel.label}
              onPress={() => nav.openPanel(panel.id, panel.label)}
              style={({ pressed }) => [styles.card, { backgroundColor: pressed ? p.hover : p.card, borderColor: p.line }]}>
              <View style={[styles.cardMark, { backgroundColor: `${panel.tint}1f` }]}><PanelMark kind={panel.icon} size={24} color={panel.tint} /></View>
              <Text style={[typeScale.rowName, { color: p.ink }]} numberOfLines={1}>{panel.label}</Text>
              <Text style={[typeScale.small, { color: p.ink2, marginTop: 2 }]} numberOfLines={1}>{panel.desc}</Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </View>
  )
}

export function MineTab({ nav }: { nav: TabNav }) {
  const { p } = useTheme()
  const { computer, team, online } = useTeam()
  const rows: { label: string; open: () => void }[] = [
    { label: t('Usage'), open: () => nav.openScreen('Settings', { screen: 'TeamUsage', initial: false }) },
    { label: t('Models'), open: () => nav.openScreen('Settings', { screen: 'Providers', initial: false }) },
    { label: t('Connectors'), open: () => nav.openScreen('Settings', { screen: 'Connectors', initial: false }) },
    { label: t('Secrets'), open: () => nav.openScreen('Settings', { screen: 'Secrets', initial: false }) },
    { label: t('Settings'), open: () => nav.openScreen('Settings') },
  ]
  return (
    <View style={{ flex: 1, backgroundColor: p.main }}>
      <TabHeader title="我的" />
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        <View style={[styles.account, { backgroundColor: p.card, borderColor: p.line }]}>
          <View style={[styles.accountMark, { backgroundColor: p.hover }]}><FishLogo size={26} /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[typeScale.rowName, { color: p.ink }]} numberOfLines={1}>{computer?.name ?? 'DS Bot'}</Text>
            <Text style={[typeScale.small, { color: p.ink3 }]} numberOfLines={1}>
              {online ? t('Connected') : t('Disconnected')} · {(team?.bots ?? []).length} {t('Bots')}
            </Text>
          </View>
        </View>
        <View style={{ height: 12 }} />
        {rows.map((row, index) => (
          <View key={row.label}>
            {index > 0 ? <View style={[styles.divider, { backgroundColor: p.line }]} /> : null}
            <Pressable accessibilityRole="button" onPress={row.open}
              style={({ pressed }) => [styles.row, { backgroundColor: pressed ? p.hover : 'transparent' }]}>
              <Text style={[typeScale.settingsRow, { color: p.ink, flex: 1 }]}>{row.label}</Text>
              <ChevronRightIcon size={16} color={p.ink3} />
            </Pressable>
          </View>
        ))}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  round: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 14, marginBottom: 8, borderRadius: radius.row, paddingHorizontal: 10, height: 36 },
  needsRow: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 12, marginBottom: 4, borderRadius: radius.row, paddingHorizontal: 12, height: 44 },
  badge: { minWidth: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  card: { width: '48.6%', borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingVertical: 12 },
  cardMark: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  account: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 12, paddingHorizontal: 14, paddingVertical: 14, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth },
  accountMark: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, paddingHorizontal: 18, marginHorizontal: 6, borderRadius: radius.row },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 24 },
  sheetScrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.25)', justifyContent: 'flex-end', paddingBottom: 24 },
  newSheet: { marginHorizontal: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  newRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 14 },
  newIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
})
