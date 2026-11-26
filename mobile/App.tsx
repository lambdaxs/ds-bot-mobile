import 'react-native-gesture-handler'
import { StatusBar } from 'expo-status-bar'
import * as SystemUI from 'expo-system-ui'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Linking, Platform, Text, useColorScheme, View } from 'react-native'
import { enableFreeze } from 'react-native-screens'
import { takePairingFragment } from './src/team/pair-fragment.ts'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { KeyboardProvider } from 'react-native-keyboard-controller'
import { DefaultTheme, NavigationContainer, type NavigationState } from '@react-navigation/native'
import { setLang } from './src/ui/i18n.ts'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { listComputers, loadComputer, loadIdentity, onPrefsChange, readPrefs, setActiveComputer, type PhoneIdentity, type SavedComputer } from './src/store.ts'
import { ComputersCtx, type ComputerActions } from './src/nav/computers.ts'
import { parseDeepLink, type ChatDeepLink } from './src/nav/deep-link.ts'
import { errorText } from './src/team/link.ts'
import { loadSeen } from './src/team/seen.ts'
import { DEMO, DemoProvider, TeamProvider, useTeam } from './src/team/context.tsx'
import { ErrorBoundary } from './src/ui/error-boundary.tsx'
import { palette, ThemeContext, useTheme } from './src/ui/tokens.ts'
import { Pair } from './src/screens/Pair.tsx'
import ShellB from './src/nav/ShellB.tsx'
import { BrowserSession } from './src/team/BrowserSession'

// Freeze unfocused stack/tab screens on native so background lists do not re-render
// during screen transitions or live chat updates.
if (Platform.OS !== 'web') enableFreeze(true)

// Colors follow the computer's prefs plus the phone's light/dark mode. The
// local appearance pref overrides the system scheme.
function useDark(): boolean {
  const system = useColorScheme() === 'dark'
  const [override, setOverride] = useState<string | null>(null)
  useEffect(() => {
    const read = () => void readPrefs().then(prefs => setOverride(prefs.theme ?? 'system')).catch(() => setOverride('system'))
    read()
    return onPrefsChange(read)
  }, [])
  return override === 'dark' || (override !== 'light' && system)
}

// The phone's language pref; undefined until read, so the first frame is not in the wrong language.
function useLang(): string | undefined {
  const [lang, setLangState] = useState<string | undefined>(undefined)
  useEffect(() => {
    const apply = (prefs: Record<string, string>) => {
      const next = prefs.lang === 'zh' || prefs.lang === 'en' ? prefs.lang : 'system'
      setLang(next)
      setLangState(next)
    }
    const read = () => void readPrefs().then(apply).catch(() => apply({}))
    read()
    return onPrefsChange(read)
  }, [])
  return lang
}

function ThemeProvider({ children }: { children: React.ReactNode }) {
  const dark = useDark()
  const { team } = useTeam()
  const value = useMemo(() => ({ dark, p: palette(dark, team?.prefs?.theme, team?.prefs?.accent) }), [dark, team?.prefs?.theme, team?.prefs?.accent])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

interface PendingDeepLink { target: ChatDeepLink; nonce: number }

// The navigator lives inside the palette provider so its container theme can
// follow the computer's theme instead of flashing the default white.
function ThemedShell({ lang, pendingLink, onConsumeLink }: { lang?: string; pendingLink?: PendingDeepLink | null; onConsumeLink?: (nonce: number) => void }) {
  const dark = useDark()
  // A language change re-mounts the navigator so every screen reads the new
  // strings; the saved navigation state keeps the user where they were.
  const navState = useRef<NavigationState | undefined>(undefined)
  const [navReady, setNavReady] = useState(false)
  useEffect(() => { setNavReady(false) }, [lang])
  const { team } = useTeam()
  const value = useMemo(() => ({ dark, p: palette(dark, team?.prefs?.theme, team?.prefs?.accent) }), [dark, team?.prefs?.theme, team?.prefs?.accent])
  useEffect(() => {
    if (Platform.OS !== 'web') void SystemUI.setBackgroundColorAsync(value.p.main).catch(() => {})
  }, [value.p.main])
  const navTheme = useMemo(() => ({
    dark,
    colors: {
      primary: value.p.accent,
      background: value.p.main,
      card: value.p.sidebar,
      text: value.p.ink,
      border: value.p.line,
      notification: value.p.accent,
    },
    fonts: DefaultTheme.fonts,
  }), [dark, value])
  return (
    <ThemeContext.Provider value={value}>
      <NavigationContainer key={lang} theme={navTheme} initialState={navState.current} onReady={() => setNavReady(true)} onStateChange={state => { navState.current = state }}>
        <ErrorBoundary>
          <ShellB navReady={navReady} pendingLink={pendingLink} onConsumeLink={onConsumeLink} />
        </ErrorBoundary>
      </NavigationContainer>
    </ThemeContext.Provider>
  )
}

function Linked({ computer, identity, lang, pendingLink, onConsumeLink }: { computer: SavedComputer; identity: PhoneIdentity; lang?: string; pendingLink?: PendingDeepLink | null; onConsumeLink?: (nonce: number) => void }) {
  return (
    <TeamProvider computer={computer} identity={identity}>
      <ThemedShell lang={lang} pendingLink={pendingLink} onConsumeLink={onConsumeLink} />
    </TeamProvider>
  )
}

function Boot({ lang }: { lang?: string }) {
  const { p } = useTheme()
  const [identity, setIdentity] = useState<PhoneIdentity | null>(null)
  const [computer, setComputer] = useState<SavedComputer | null | undefined>(undefined)
  const [bootError, setBootError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [offer, setOffer] = useState<string | null>(null)
  const [pendingLink, setPendingLink] = useState<PendingDeepLink | null>(null)
  const linkNonce = useRef(0)
  const [seenReady, setSeenReady] = useState(false)

  useEffect(() => {
    void loadSeen().finally(() => setSeenReady(true))
    if (DEMO) return
    Promise.all([loadIdentity(), loadComputer()])
      .then(([nextIdentity, saved]) => { setIdentity(nextIdentity); setComputer(saved ?? null) })
      .catch(failure => setBootError(errorText(failure)))
  }, [])

  // Deep links opened from the system camera (pairing) or push notifications (chat jump)
  // arrive on whatever screen is showing, both on cold start and warm resume.
  useEffect(() => {
    const open = (url?: string | null) => {
      const parsed = parseDeepLink(url)
      if (parsed === null) return
      if (parsed.type === 'pair') { setOffer(parsed.uri); setAdding(true); return }
      setAdding(false)
      setOffer(null)
      setPendingLink({ target: parsed, nonce: ++linkNonce.current })
    }
    if (Platform.OS === 'web') {
      const uri = takePairingFragment(window.location, window.history)
      if (uri !== undefined) { setOffer(uri); setAdding(true) }
      return
    }
    void Linking.getInitialURL().then(open)
    const subscription = Linking.addEventListener('url', event => open(event.url))
    return () => subscription.remove()
  }, [])

  // If a chat deep link names another paired computer via ?host=<hostDeviceId>, switch to it first.
  useEffect(() => {
    const targetHost = pendingLink?.target.host
    if (!targetHost || computer === undefined || computer === null || computer.hostDeviceId === targetHost) return
    let cancelled = false
    void listComputers().then(({ computers }) => {
      if (cancelled) return
      if (!computers.some(entry => entry.hostDeviceId === targetHost)) {
        // Unknown host id: drop the host constraint so the current computer still handles the jump.
        setPendingLink(current => (current?.nonce === pendingLink.nonce ? { ...current, target: { ...current.target, host: undefined } } : current))
        return
      }
      return setActiveComputer(targetHost).then(loadComputer).then(next => { if (!cancelled && next) setComputer(next) })
    }).catch(() => {})
    return () => { cancelled = true }
  }, [pendingLink, computer])

  const consumeLink = useCallback((nonce: number) => {
    setPendingLink(current => (current?.nonce === nonce ? null : current))
  }, [])

  const actions = useMemo<ComputerActions>(() => ({
    add: () => setAdding(true),
    switchTo: id => void setActiveComputer(id).then(loadComputer).then(next => setComputer(next ?? null)),
    reload: () => void loadComputer().then(next => setComputer(next ?? null)),
  }), [])
  const paired = useCallback((next: SavedComputer) => { setAdding(false); setOffer(null); setComputer(next) }, [])

  if (DEMO && lang !== undefined && seenReady) {
    return <ComputersCtx.Provider value={actions}><DemoProvider><ThemedShell lang={lang} pendingLink={pendingLink} onConsumeLink={consumeLink} /></DemoProvider></ComputersCtx.Provider>
  }
  if (bootError !== null) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: p.main }}><Text style={{ color: p.danger }}>{bootError}</Text></View>
  if (identity === null || computer === undefined || lang === undefined || !seenReady) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: p.main }}><ActivityIndicator color={p.accent} /></View>
  if (computer === null || adding) return <ThemeProvider><Pair identity={identity} offer={offer} onPaired={paired} onCancel={computer !== null ? () => { setAdding(false); setOffer(null) } : undefined} /></ThemeProvider>
  return <ComputersCtx.Provider value={actions}><Linked computer={computer} identity={identity} lang={lang} pendingLink={pendingLink} onConsumeLink={consumeLink} /></ComputersCtx.Provider>
}

export default function App() {
  const dark = useDark()
  const lang = useLang()
  const rootTheme = useMemo(() => ({ dark, p: palette(dark) }), [dark])
  useEffect(() => {
    if (Platform.OS !== 'web') void SystemUI.setBackgroundColorAsync(rootTheme.p.main).catch(() => {})
  }, [rootTheme.p.main])
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <SafeAreaProvider>
          <ThemeContext.Provider value={rootTheme}>
            <ErrorBoundary>
              <BrowserSession><Boot lang={lang} /></BrowserSession>
            </ErrorBoundary>
          </ThemeContext.Provider>
          <StatusBar style={dark ? 'light' : 'dark'} />
        </SafeAreaProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  )
}
