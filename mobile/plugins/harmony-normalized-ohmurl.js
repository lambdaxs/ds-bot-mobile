const { withProjectBuildProfile } = require('@expo-harmony/config-plugins')

// Bytecode HAR dependencies (e.g. @candies/image_cropper pulled by expo-image-picker)
// require `buildOption.strictMode.useNormalizedOHMUrl: true` in harmony/build-profile.json5.
module.exports = function withNormalizedOHMUrl(config) {
  return withProjectBuildProfile(config, mod => {
    const products = mod.modResults?.app?.products
    if (Array.isArray(products)) {
      for (const product of products) {
        if (product && typeof product === 'object') {
          product.buildOption = {
            ...(product.buildOption ?? {}),
            strictMode: {
              ...(product.buildOption?.strictMode ?? {}),
              useNormalizedOHMUrl: true,
            },
          }
        }
      }
    }
    return mod
  })
}
