import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { WebView as RNWebView } from 'react-native-webview'
import * as Clipboard from 'expo-clipboard'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTeam } from '../team/context.tsx'
import { gatewayBaseUrl, panelWarmUrl, requestPanelEnterUrl, type Panel, type PanelEnterMode } from '../nav/panels.ts'
import { openChat } from '../nav/open-chat.ts'
import { resolvePluginEngine } from '../plugins/registry.ts'
import { registerBuiltinNativePlugins } from '../plugins/register-all.ts'
import { t } from '../ui/i18n.ts'

registerBuiltinNativePlugins()
import { type as typeScale, useTheme } from '../ui/tokens.ts'
import { ChevronLeftIcon, DotsIcon, RefreshIcon } from '../ui/icons.tsx'

// The package's component type does not resolve under this project's strict settings;
// the props below are the documented ones, so the value is used through a loose type.
const WebView = RNWebView as unknown as React.ComponentType<any>

// Track hosts whose WebView already received a valid 28-day dsbot-mobile session cookie
// during this app process so subsequent plugin switches skip the ticket + 303 hop.
const warmSessionHosts = new Set<string>()

export function PanelScreen({ route, navigation }: any) {
  const { p, dark } = useTheme()
  const insets = useSafeAreaInsets()
  const { computer, identity, team } = useTeam()

  const routePanel = route.params?.panel as Panel | undefined
  const panelId = String(routePanel?.id ?? route.params?.panelId ?? '')
  const title = String(route.params?.title ?? routePanel?.label ?? panelId)
  const directTargetParam = typeof route.params?.directTarget === 'string' ? route.params.directTarget : undefined

  const panel: Panel = useMemo(() => (
    routePanel ?? {
      id: panelId,
      label: title,
      desc: '',
      icon: 'grid',
      tint: '#3b82f6',
      apiVersion: 1,
      minNativeVersion: 1,
    }
  ), [routePanel, panelId, title])

  const [forceWeb, setForceWeb] = useState(false)
  const [refreshSeq, setRefreshSeq] = useState(0)
  const [entryUrl, setEntryUrl] = useState<string | null>(null)
  const [baseUrl, setBaseUrl] = useState<string | null>(null)
  const [authenticating, setAuthenticating] = useState(false)
  const [progress, setProgress] = useState(0)
  const [failed, setFailed] = useState<string | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const retriedAuthRef = useRef(false)
  const web = useRef<any>(null)

  const resolution = useMemo(
    () => resolvePluginEngine(panel, { forceWeb, directTarget: directTargetParam }),
    [panel, forceWeb, directTargetParam],
  )
  const webMode: PanelEnterMode = resolution.engine === 'direct' ? 'direct' : 'shell'
  const themeName: 'dark' | 'light' = dark ? 'dark' : 'light'

  const openSession = useCallback(async (forceTicket = false) => {
    if (!computer || !identity) {
      setAuthenticating(false)
      setFailed(t('Server connection is not ready yet'))
      return
    }
    const base = gatewayBaseUrl(computer.server)
    if (base === null) {
      setAuthenticating(false)
      setFailed(t('Server connection is not ready yet'))
      return
    }
    setBaseUrl(base)
    setFailed(null)
    setProgress(0.15)

    // Fast path: if this host already has a warm WebView cookie in this session,
    // load the pure micro-shell or direct page immediately (0 ticket round-trip, 0 redirect).
    if (!forceTicket && warmSessionHosts.has(computer.hostDeviceId)) {
      const url = panelWarmUrl(base, panel.id, {
        mode: webMode,
        target: resolution.directTarget,
        theme: themeName,
      })
      setEntryUrl(url)
      setAuthenticating(false)
      setReloadKey(n => n + 1)
      return
    }

    setAuthenticating(true)
    try {
      const { url } = await requestPanelEnterUrl(computer, identity, panel.id, {
        mode: webMode,
        target: resolution.directTarget,
        theme: themeName,
      })
      warmSessionHosts.add(computer.hostDeviceId)
      retriedAuthRef.current = forceTicket
      setEntryUrl(url)
      setReloadKey(n => n + 1)
    } catch (error) {
      setFailed(error instanceof Error ? error.message : String(error))
      setProgress(1)
    } finally {
      setAuthenticating(false)
    }
  }, [computer, identity, panel.id, webMode, resolution.directTarget, themeName])

  useEffect(() => {
    if (resolution.engine === 'native') {
      setEntryUrl(null)
      setAuthenticating(false)
      setFailed(null)
      setProgress(0)
      return
    }
    retriedAuthRef.current = false
    void openSession(false)
  }, [resolution.engine, openSession])

  const handleOpenChat = useCallback((prompt?: string) => {
    if (prompt && prompt.trim() !== '') {
      void Clipboard.setStringAsync(prompt).catch(() => {})
    }
    const mainBot = team?.bots?.find(b => b.id === team?.mainBotId) ?? team?.bots?.[0]
    if (mainBot) {
      openChat(navigation, { kind: 'bot', id: mainBot.id })
    } else {
      navigation.navigate('Tabs', { screen: 'Bots' })
    }
  }, [team, navigation])

  const handleOpenDirect = useCallback((targetPath: string, nextTitle?: string) => {
    navigation.push('Panel', {
      panel,
      panelId: panel.id,
      title: nextTitle ?? title,
      directTarget: targetPath,
    })
  }, [navigation, panel, title])

  const handleWebMessage = useCallback((event: any) => {
    const raw = event?.nativeEvent?.data
    if (typeof raw !== 'string') return
    let msg: any = null
    try { msg = JSON.parse(raw) } catch { return }
    if (!msg || typeof msg !== 'object') return
    if (msg.type === 'copy' && typeof msg.text === 'string') {
      void Clipboard.setStringAsync(msg.text).catch(() => {})
    } else if (msg.type === 'open-chat') {
      handleOpenChat(typeof msg.prompt === 'string' ? msg.prompt : undefined)
    }
  }, [handleOpenChat])

  const handleRefresh = () => {
    if (resolution.engine === 'native') {
      setRefreshSeq(n => n + 1)
      return
    }
    if (failed !== null || entryUrl === null) {
      void openSession(true)
      return
    }
    setFailed(null)
    setProgress(0.15)
    web.current?.reload()
  }

  const handleOpenExternal = async () => {
    setMenuOpen(false)
    if (computer && identity) {
      try {
        const { url } = await requestPanelEnterUrl(computer, identity, panel.id, {
          mode: webMode,
          target: resolution.directTarget,
          theme: themeName,
        })
        await Linking.openURL(url)
        return
      } catch { /* fall back to baseUrl */ }
    }
    if (baseUrl) void Linking.openURL(baseUrl).catch(() => {})
  }

  const canSwitchToNative = resolution.spec !== undefined && resolution.reason === 'user-web'
  const NativeComponent = resolution.engine === 'native' ? resolution.spec?.component : undefined

  return (
    <View style={{ flex: 1, backgroundColor: p.main }}>
      <View style={{ paddingTop: insets.top + 6, paddingBottom: 8, paddingHorizontal: 10, backgroundColor: p.main, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: p.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('Back')} onPress={() => navigation.goBack()} hitSlop={8} style={styles.back}>
            <ChevronLeftIcon size={20} color={p.ink2} />
          </Pressable>
          <View style={{ flex: 1, alignItems: 'center', minWidth: 0 }}>
            <Text style={[typeScale.headerTitle, { color: p.ink }]} numberOfLines={1}>{title}</Text>
            {resolution.reason === 'version-fallback' ? (
              <Text style={{ fontSize: 10, color: p.ink3, marginTop: 1 }} numberOfLines={1}>{t('Plugin updated — using web version')}</Text>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('Refresh')} onPress={handleRefresh} hitSlop={6} style={styles.iconBtn}>
              <RefreshIcon size={18} color={p.ink2} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t('Actions')} onPress={() => setMenuOpen(true)} hitSlop={6} style={styles.iconBtn}>
              <DotsIcon size={20} color={p.ink2} />
            </Pressable>
          </View>
        </View>
      </View>

      {resolution.engine !== 'native' ? (
        <View style={{ height: 2, backgroundColor: 'transparent' }}>
          {progress > 0 && progress < 1 ? <View style={{ height: 2, width: `${Math.max(12, Math.round(progress * 100))}%`, backgroundColor: p.accent }} /> : null}
        </View>
      ) : null}

      <View style={{ flex: 1 }}>
        {NativeComponent !== undefined && computer && identity ? (
          <NativeComponent
            panel={panel}
            computer={computer}
            identity={identity}
            onOpenWebShell={() => setForceWeb(true)}
            onOpenDirect={handleOpenDirect}
            onOpenChat={handleOpenChat}
            refreshSeq={refreshSeq}
            navigation={navigation}
          />
        ) : (
          <>
            {entryUrl !== null ? (
              <WebView
                key={reloadKey}
                ref={web}
                source={{ uri: entryUrl }}
                incognito={false}
                cacheEnabled
                sharedCookiesEnabled
                thirdPartyCookiesEnabled
                onMessage={handleWebMessage}
                onLoadStart={() => { setProgress(0.15); setFailed(null) }}
                onLoadProgress={(event: any) => { setProgress(Number(event?.nativeEvent?.progress ?? 0)) }}
                onLoadEnd={() => { setProgress(1) }}
                onError={(event: any) => { setProgress(1); setFailed(event.nativeEvent.description ?? 'load failed') }}
                onHttpError={(event: any) => {
                  const status = Number(event?.nativeEvent?.statusCode ?? 0)
                  if (status === 401 && computer && !retriedAuthRef.current) {
                    warmSessionHosts.delete(computer.hostDeviceId)
                    retriedAuthRef.current = true
                    void openSession(true)
                    return
                  }
                  setProgress(1)
                  setFailed(status === 401 ? t('Session expired, tap Retry to reconnect') : `HTTP ${status}`)
                }}
                onShouldStartLoadWithRequest={(request: any) => {
                  if (request.url.startsWith('http://') || request.url.startsWith('https://') || request.url.startsWith('about:')) return true
                  void Linking.openURL(request.url)
                  return false
                }}
                allowsBackForwardNavigationGestures
                setSupportMultipleWindows={false}
                style={{ flex: 1, backgroundColor: p.main }}
              />
            ) : null}
            {authenticating ? (
              <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: p.main, gap: 10 }]}>
                <ActivityIndicator color={p.accent} />
                <Text style={[typeScale.small, { color: p.ink3 }]}>{t('Connecting…')}</Text>
              </View>
            ) : null}
            {failed !== null && !authenticating ? (
              <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: p.main, padding: 24, gap: 12 }]}>
                <Text style={[typeScale.small, { color: p.danger, textAlign: 'center' }]}>{failed}</Text>
                <Pressable accessibilityRole="button" onPress={() => void openSession(true)} hitSlop={8}
                  style={({ pressed }) => [styles.retryBtn, { backgroundColor: p.accent, opacity: pressed ? 0.85 : 1 }]}>
                  <Text style={[typeScale.small, { color: p.accentInk, fontWeight: '600' }]}>{t('Retry')}</Text>
                </Pressable>
              </View>
            ) : null}
          </>
        )}
      </View>

      {menuOpen ? (
        <Modal visible transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
          <Pressable style={styles.scrim} onPress={() => setMenuOpen(false)} accessibilityLabel={t('Close')}>
            <View style={[styles.sheet, { backgroundColor: p.card, borderColor: p.line }]}>
              {resolution.engine === 'native' ? (
                <>
                  <Pressable accessibilityRole="button" onPress={() => { setMenuOpen(false); setForceWeb(true) }} style={({ pressed }) => [styles.sheetRow, pressed && { backgroundColor: p.hover }]}>
                    <Text style={[typeScale.settingsRow, { color: p.ink }]}>{t('Open plugin web version')}</Text>
                  </Pressable>
                  <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
                </>
              ) : null}
              {canSwitchToNative ? (
                <>
                  <Pressable accessibilityRole="button" onPress={() => { setMenuOpen(false); setForceWeb(false) }} style={({ pressed }) => [styles.sheetRow, pressed && { backgroundColor: p.hover }]}>
                    <Text style={[typeScale.settingsRow, { color: p.ink }]}>{t('Switch to native view')}</Text>
                  </Pressable>
                  <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
                </>
              ) : null}
              {resolution.engine !== 'native' ? (
                <>
                  <Pressable accessibilityRole="button" onPress={() => { setMenuOpen(false); void openSession(true) }} style={({ pressed }) => [styles.sheetRow, pressed && { backgroundColor: p.hover }]}>
                    <Text style={[typeScale.settingsRow, { color: p.ink }]}>{t('Reconnect session')}</Text>
                  </Pressable>
                  <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
                </>
              ) : null}
              <Pressable accessibilityRole="button" onPress={() => void handleOpenExternal()} style={({ pressed }) => [styles.sheetRow, pressed && { backgroundColor: p.hover }]}>
                <Text style={[typeScale.settingsRow, { color: p.ink }]}>{t('Open in browser')}</Text>
              </Pressable>
              <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: p.line }} />
              <Pressable accessibilityRole="button" onPress={() => setMenuOpen(false)} style={({ pressed }) => [styles.sheetRow, pressed && { backgroundColor: p.hover }]}>
                <Text style={[typeScale.settingsRow, { color: p.ink3 }]}>{t('Cancel')}</Text>
              </Pressable>
            </View>
          </Pressable>
        </Modal>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  back: { width: 44, height: 40, alignItems: 'center', justifyContent: 'center' },
  iconBtn: { width: 38, height: 40, alignItems: 'center', justifyContent: 'center' },
  retryBtn: { paddingHorizontal: 20, paddingVertical: 9, borderRadius: 10 },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.32)', justifyContent: 'flex-end', paddingBottom: 24 },
  sheet: { marginHorizontal: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  sheetRow: { paddingVertical: 15, paddingHorizontal: 18 },
})
