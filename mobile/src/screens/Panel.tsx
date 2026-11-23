import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { WebView as RNWebView } from 'react-native-webview'

// The package's component type does not resolve under this project's strict settings;
// the props below are the documented ones, so the value is used through a loose type.
const WebView = RNWebView as unknown as React.ComponentType<any>
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as SecureStore from '../storage'
import { t } from '../ui/i18n.ts'
import { radius, type as typeScale, useTheme } from '../ui/tokens.ts'
import { ChevronLeftIcon } from '../ui/icons.tsx'

const URL_KEY = 'dsbot.webEntry'
// A build may carry the entry for testing; a normal build has none and asks once.
const DEFAULT_ENTRY = (process.env.EXPO_PUBLIC_WEB_ENTRY ?? '').trim() || null

// A pasted entry may carry the gateway's HTTP Basic account as user:pass@ in it. The
// WebView cannot show a login prompt for us, so the account is taken out of the URL
// and handed to the WebView as its Basic credential.
export function splitCredential(entry: string): { url: string; auth?: { username: string; password: string } } {
  try {
    const parsed = new URL(entry)
    if (parsed.username === '' && parsed.password === '') return { url: entry }
    const auth = { username: decodeURIComponent(parsed.username), password: decodeURIComponent(parsed.password) }
    parsed.username = ''
    parsed.password = ''
    return { url: parsed.toString(), auth }
  } catch {
    return { url: entry }
  }
}

// The plugin panels are web apps, so they open here in a WebView. The entry is the
// phone gateway's address (with its device key); it is asked for once and kept in the
// app's private storage, since the link itself is the credential.
export function PanelScreen({ route, navigation }: any) {
  const { p, dark } = useTheme()
  const insets = useSafeAreaInsets()
  const panelId = String(route.params?.panelId ?? '')
  const title = String(route.params?.title ?? '')
  const [entry, setEntry] = useState<string | null | undefined>(undefined)
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState<string | null>(null)
  const web = useRef<any>(null)

  useEffect(() => {
    void SecureStore.getItemAsync(URL_KEY).then(saved => { const next = saved ?? DEFAULT_ENTRY; setEntry(next); setDraft(next ?? '') })
  }, [])

  const save = useCallback(async () => {
    const text = draft.trim()
    if (text === '') return
    await SecureStore.setItemAsync(URL_KEY, text)
    setEntry(text)
    setFailed(null)
    setLoading(true)
  }, [draft])

  // The web app opens a panel through its own layout object; the phone asks for it
  // with an event the mobile shell listens to, so nothing here depends on the web
  // bundle's internals.
  const injected = `
    (function () {
      var tries = 0;
      function open() {
        try { window.dispatchEvent(new CustomEvent('dsbot:open-panel', { detail: ${JSON.stringify(panelId)} })); } catch (e) {}
        if (++tries < 20) setTimeout(open, 400);
      }
      setTimeout(open, 300);
      true;
    })();`

  if (entry === undefined) return <View style={{ flex: 1, backgroundColor: p.main }} />
  if (entry === null) {
    return (
      <View style={{ flex: 1, backgroundColor: p.main, paddingTop: insets.top + 6 }}>
        <View style={styles.head}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('Back')} onPress={() => navigation.goBack()} hitSlop={8} style={styles.back}>
            <ChevronLeftIcon size={20} color={p.ink2} />
          </Pressable>
          <Text style={[typeScale.headerTitle, { color: p.ink }]}>{title}</Text>
          <View style={styles.back} />
        </View>
        <View style={{ padding: 20, gap: 12 }}>
          <Text style={[typeScale.small, { color: p.ink2 }]}>插件面板是网页，需要在 App 里打开它。把手机网页版入口链接粘进来一次，之后都记住。公网地址要把 Basic 账号写在前面：https://账号:密码@bot.xsdota.com/</Text>
          <TextInput value={draft} onChangeText={setDraft} placeholder="http://192.168.31.x:8099/?k=…"
            placeholderTextColor={p.ink3} autoCapitalize="none" autoCorrect={false} multiline
            style={[styles.input, { color: p.ink, borderColor: p.line2, backgroundColor: p.card }]} />
          <Pressable accessibilityRole="button" onPress={() => void save()} style={({ pressed }) => [styles.primary, { backgroundColor: p.accent, opacity: pressed ? 0.85 : 1 }]}>
            <Text style={{ color: p.accentInk, fontSize: 15, fontWeight: '600' }}>保存并打开</Text>
          </Pressable>
        </View>
      </View>
    )
  }
  const target = splitCredential(entry)
  return (
    <View style={{ flex: 1, backgroundColor: p.main }}>
      <View style={{ paddingTop: insets.top + 6, paddingBottom: 8, paddingHorizontal: 10, backgroundColor: p.main }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('Back')} onPress={() => navigation.goBack()} hitSlop={8} style={styles.back}>
            <ChevronLeftIcon size={20} color={p.ink2} />
          </Pressable>
          <Text style={[typeScale.headerTitle, { color: p.ink, flex: 1, textAlign: 'center' }]} numberOfLines={1}>{title}</Text>
          <View style={styles.back} />
        </View>
      </View>
      <View style={{ flex: 1 }}>
        <WebView
          ref={web}
          source={{ uri: target.url }}
          basicAuthCredential={target.auth}
          incognito={false}
          cacheEnabled
          injectedJavaScript={injected}
          onLoadStart={() => { setLoading(true); setFailed(null) }}
          onLoadEnd={() => setLoading(false)}
          onError={(event: any) => { setLoading(false); setFailed(event.nativeEvent.description ?? 'load failed') }}
          onHttpError={(event: any) => { setLoading(false); setFailed(`HTTP ${event.nativeEvent.statusCode}`) }}
          onShouldStartLoadWithRequest={(request: any) => {
            if (request.url.startsWith('http://') || request.url.startsWith('https://') || request.url.startsWith('about:')) return true
            void Linking.openURL(request.url)
            return false
          }}
          allowsBackForwardNavigationGestures
          setSupportMultipleWindows={false}
          style={{ flex: 1, backgroundColor: p.main }}
        />
        {loading ? <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? p.main : p.main }]}><ActivityIndicator color={p.accent} /></View> : null}
        {failed !== null ? (
          <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: p.main, padding: 24, gap: 10 }]}>
            <Text style={[typeScale.small, { color: p.danger, textAlign: 'center' }]}>{failed}</Text>
            <Pressable accessibilityRole="button" onPress={() => { setFailed(null); setLoading(true); web.current?.reload() }} hitSlop={8}>
              <Text style={[typeScale.small, { color: p.accent }]}>{t('Retry')}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => { setEntry(null); setDraft('') }} hitSlop={8}>
              <Text style={[typeScale.small, { color: p.ink3 }]}>换一个入口地址</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingBottom: 8 },
  back: { width: 44, height: 40, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 84, borderRadius: radius.input, borderWidth: 1, padding: 10, fontSize: 14, textAlignVertical: 'top' },
  primary: { height: 44, borderRadius: radius.input, alignItems: 'center', justifyContent: 'center' },
})
