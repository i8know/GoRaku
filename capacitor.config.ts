import type { CapacitorConfig } from "@capacitor/cli";
import { AIZOME_KON_HEX, APP_ID, APP_NAME } from "./src/core/mobileConfig";

const config: CapacitorConfig = {
  appId: APP_ID,
  appName: APP_NAME,
  webDir: "dist",
  server: {
    // Serve bundled local `dist/` assets under `https://localhost` without cleartext or remote URL.
    androidScheme: "https",
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    // WebView debugging is explicitly gated to debuggable builds in MainActivity.java;
    // keep Capacitor's global override disabled so release builds never expose DevTools.
    webContentsDebuggingEnabled: false,
    backgroundColor: AIZOME_KON_HEX,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      launchAutoHide: true,
      backgroundColor: AIZOME_KON_HEX,
      androidSplashResourceName: "splash",
      showSpinner: false,
    },
    StatusBar: {
      style: "DARK",
      backgroundColor: AIZOME_KON_HEX,
      overlaysWebView: false,
    },
    LocalNotifications: {
      smallIcon: "ic_stat_goraku",
      iconColor: AIZOME_KON_HEX,
    },
  },
};

export default config;
