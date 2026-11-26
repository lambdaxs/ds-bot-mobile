import type { ComponentType } from 'react'
import type { Panel } from '../nav/panels.ts'
import type { PhoneIdentity, SavedComputer } from '../store.ts'

export interface NativePluginProps {
  panel: Panel
  computer: SavedComputer
  identity: PhoneIdentity
  /** Switch the current screen to the server's Pure Plugin Micro-Shell web version. */
  onOpenWebShell: () => void
  /** Open a pure standalone page (e.g. /games/bingxue/ or /home/) fullscreen in WebView. */
  onOpenDirect: (targetPath: string, title?: string) => void
  /** Jump back to native Messages chat with an optional prefilled prompt. */
  onOpenChat: (prompt?: string) => void
  /** Exposed so the unified header refresh button can trigger plugin refresh. */
  refreshSeq: number
  navigation: any
}

export interface NativePluginSpec {
  id: string
  /** Highest server plugin apiVersion this native implementation supports. */
  supportedApiVersion: number
  component: ComponentType<NativePluginProps>
}

export type PluginEngineKind = 'native' | 'direct' | 'shell'
export type PluginEngineReason = 'native' | 'user-web' | 'version-fallback' | 'direct' | 'shell'

export interface PluginEngineResolution {
  engine: PluginEngineKind
  reason: PluginEngineReason
  spec?: NativePluginSpec
  directTarget?: string
}

const nativeRegistry = new Map<string, NativePluginSpec>()

/** Register a React Native plugin implementation for a DSH panel id. */
export function registerNativePlugin(spec: NativePluginSpec): void {
  nativeRegistry.set(spec.id, spec)
}

export function getNativePlugin(id: string): NativePluginSpec | undefined {
  return nativeRegistry.get(id)
}

export function listNativePluginIds(): string[] {
  return [...nativeRegistry.keys()]
}

/**
 * Decide whether a panel opens in Native Engine, Pure Direct Web, or Pure Plugin Micro-Shell.
 *
 * Alignment contract:
 *  - If user explicitly requested the web version (`forceWeb`), always use Pure Micro-Shell.
 *  - If a native plugin is registered AND compatible with server `apiVersion` & `minNativeVersion`,
 *    use Native Engine.
 *  - If the server upgraded `apiVersion` or `minNativeVersion` beyond what this App supports,
 *    automatically fall back to Pure Micro-Shell so the user always gets the latest working UI.
 *  - If the plugin declares a pure standalone `directPath` (e.g. /home/), load it directly.
 *  - Otherwise load via Pure Plugin Micro-Shell (/api/mobile/panel/<id>).
 */
export function resolvePluginEngine(
  panel: Pick<Panel, 'id' | 'apiVersion' | 'minNativeVersion' | 'directPath'>,
  opts?: {
    forceWeb?: boolean
    directTarget?: string
    lookup?: (id: string) => NativePluginSpec | undefined
  },
): PluginEngineResolution {
  if (opts?.directTarget) {
    return { engine: 'direct', reason: 'direct', directTarget: opts.directTarget }
  }
  const lookup = opts?.lookup ?? getNativePlugin
  const spec = lookup(panel.id)

  if (opts?.forceWeb === true) {
    return { engine: 'shell', reason: 'user-web', spec }
  }

  if (spec !== undefined) {
    const serverApi = panel.apiVersion ?? 1
    const minNative = panel.minNativeVersion ?? 1
    if (serverApi <= spec.supportedApiVersion && minNative <= spec.supportedApiVersion) {
      return { engine: 'native', reason: 'native', spec }
    }
    return { engine: 'shell', reason: 'version-fallback', spec }
  }

  if (panel.directPath) {
    return { engine: 'direct', reason: 'direct', directTarget: panel.directPath }
  }

  return { engine: 'shell', reason: 'shell' }
}
