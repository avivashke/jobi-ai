/**
 * Capacitor configuration for packaging Jobi AI (Cloudflare Pages `dist`)
 * into native iOS (App Store) and Android (Google Play) apps.
 *
 * See docs/mobile-app-stores.md for build and store submission steps.
 */
const config = {
  appId: "ai.jobi.app",
  appName: "Jobi AI",
  webDir: "dist",
  bundledWebRuntime: false,
  server: {
    androidScheme: "https",
    iosScheme: "https",
    // Point native builds at the live Cloudflare Pages deployment so same-origin `/api/*` cookies work seamlessly:
    url: "https://jobi-web-efe.pages.dev",
    cleartext: false,
  },
  ios: {
    contentInset: "automatic",
    preferredContentMode: "mobile",
    backgroundColor: "#f8fafc",
  },
  android: {
    backgroundColor: "#f8fafc",
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      backgroundColor: "#0f172a",
      showSpinner: false,
    },
    StatusBar: {
      style: "DARK",
      backgroundColor: "#0f172a",
    },
  },
};

export default config;
