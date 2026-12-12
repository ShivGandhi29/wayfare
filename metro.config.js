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

module.exports = config
