/** Android APK / iOS IPA wrapper. See BUILD.md. */
import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.grandparking.app",
  appName: "Grand Parking",
  webDir: "dist",
  backgroundColor: "#1b1d20",
  android: { backgroundColor: "#1b1d20" },
  ios: { backgroundColor: "#1b1d20", contentInset: "never", scrollEnabled: false },
};

// Capacitor has no orientation key: `node scripts/native-landscape.mjs` locks landscape
// in AndroidManifest.xml and Info.plist after `cap add`.
export default config;
