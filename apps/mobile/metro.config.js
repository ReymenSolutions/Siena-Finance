// Expo's default config auto-detects the pnpm monorepo. expo-sqlite on web
// ships a WebAssembly build, so .wasm must be treated as an asset.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push('wasm');
config.server = {
  ...config.server,
  // expo-sqlite web needs SharedArrayBuffer, which requires cross-origin isolation.
  enhanceMiddleware: (middleware) => (req, res, next) => {
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    middleware(req, res, next);
  },
};
module.exports = config;
