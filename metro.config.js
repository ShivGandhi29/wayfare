// expo-sqlite needs two things on web that Metro doesn't do by default:
// wasm as a bundleable asset, and the COOP/COEP headers SharedArrayBuffer
// requires. Without this file the native (iOS/Android) build works fine
// and the web build fails -- easy to miss since nothing here affects native
// at all. Production web hosting needs the same two headers set at the
// server/CDN level; this only covers `expo start --web`.
// https://docs.expo.dev/versions/v58.0.0/sdk/sqlite/
const { getDefaultConfig } = require('expo/metro-config')

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname)

config.resolver.assetExts.push('wasm')

config.server.enhanceMiddleware = (middleware) => {
  return (req, res, next) => {
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless')
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
    middleware(req, res, next)
  }
}

// countrycitystatejson's ESM build lazy-loads each country's data with
// `import('./x.json', { with: { type: 'json' } })` -- import-attributes
// syntax Metro's transformer rejects ("Invalid call" TransformError). Its
// CJS build does the same lazy-loading with plain `require()`, which Metro
// handles natively, so force CJS resolution for this one package rather
// than changing conditions project-wide.
// Metro's exports-map "import"/"require" condition comes from whether the
// *importing* file used ESM or CJS syntax (context.isESMImport), not from
// unstable_conditionNames -- forcing isESMImport: false for this package is
// what actually picks its CJS build regardless of our own import syntax.
const defaultResolveRequest = config.resolver.resolveRequest
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'countrycitystatejson' || moduleName.startsWith('countrycitystatejson/')) {
    return context.resolveRequest({ ...context, isESMImport: false }, moduleName, platform)
  }
  return defaultResolveRequest
    ? defaultResolveRequest(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform)
}

module.exports = config
