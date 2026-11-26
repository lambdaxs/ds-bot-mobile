import { registerNativePlugin } from './registry.ts'
import { OpsBoardPlugin } from './ops-board/OpsBoardPlugin.tsx'
import { GamesPlugin } from './games/GamesPlugin.tsx'
import { MusicPlugin } from './music/MusicPlugin.tsx'
import { CloudDrivePlugin } from './cloud-drive/CloudDrivePlugin.tsx'
import { KnowledgeBasePlugin } from './knowledge-base/KnowledgeBasePlugin.tsx'

let registered = false

/** Register all built-in React Native plugin implementations once at startup. */
export function registerBuiltinNativePlugins(): void {
  if (registered) return
  registered = true

  registerNativePlugin({
    id: 'ops-board',
    supportedApiVersion: 1,
    component: OpsBoardPlugin,
  })

  registerNativePlugin({
    id: 'games',
    supportedApiVersion: 1,
    component: GamesPlugin,
  })

  registerNativePlugin({
    id: 'music',
    supportedApiVersion: 1,
    component: MusicPlugin,
  })

  registerNativePlugin({
    id: 'cloud-drive',
    supportedApiVersion: 1,
    component: CloudDrivePlugin,
  })

  registerNativePlugin({
    id: 'knowledge-base',
    supportedApiVersion: 1,
    component: KnowledgeBasePlugin,
  })
}
