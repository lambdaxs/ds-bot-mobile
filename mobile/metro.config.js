const { getDefaultConfig } = require('expo/metro-config')
const { withHarmonyConfig } = require('@expo-harmony/metro-config')
const path = require('node:path')

const config = getDefaultConfig(__dirname)
// link/: the shared link layer; ds-bot/: the team's themes and characters are
// imported straight from src/client so the app keeps the desktop look, and the
// IM platform names from src/shared.
config.watchFolders = [path.resolve(__dirname, '../link'), path.resolve(__dirname, '../ds-bot/src/client'), path.resolve(__dirname, '../ds-bot/src/shared')]

const harmonyConfig = withHarmonyConfig(config, {
  projectRoot: __dirname,
  enabled: process.env.EXPO_HARMONY === '1',
})

// RN 0.86 removed the legacy Paper shim (`ReactNative`), keeping `ReactFabric`.
// Redirect gesture-handler 2.30's legacy RNRenderer import cleanly to ReactFabric.
const prevResolveRequest = harmonyConfig.resolver?.resolveRequest
harmonyConfig.resolver = {
  ...harmonyConfig.resolver,
  resolveRequest(context, moduleName, platform) {
    const nextName = moduleName === 'react-native/Libraries/Renderer/shims/ReactNative'
      ? 'react-native/Libraries/Renderer/shims/ReactFabric'
      : moduleName
    if (typeof prevResolveRequest === 'function') {
      return prevResolveRequest(context, nextName, platform)
    }
    return context.resolveRequest(context, nextName, platform)
  },
}

module.exports = harmonyConfig
