import { existsSync } from "node:fs";
import type { ExpoConfig } from "expo/config";

const production = process.env.APP_ENV === "production";
/** Firebase settings for push. Kept out of git; without the file the app runs, but isn't woken by calls or messages. */
const firebase = process.env.GOOGLE_SERVICES_JSON ?? "./google-services.json";

export default {
  name: "Elora", slug: "elora", scheme: "elora", version: "0.1.0", orientation: "portrait", userInterfaceStyle: "automatic",
  icon: "./assets/icon.png", platforms: ["android"],
  extra: { eas: { projectId: process.env.EXPO_PROJECT_ID } },
  android: {
    package: "app.elora.family",
    versionCode: Number(process.env.ANDROID_VERSION_CODE ?? 1), // phones refuse an update with a lower number
    adaptiveIcon: { foregroundImage: "./assets/adaptive.png", backgroundColor: "#C2185B" },
    ...(existsSync(firebase) ? { googleServicesFile: firebase } : {}),
    permissions: ["RECORD_AUDIO", "CAMERA", "MODIFY_AUDIO_SETTINGS", "BLUETOOTH_CONNECT", "POST_NOTIFICATIONS", "VIBRATE"],
    blockedPermissions: ["android.permission.SYSTEM_ALERT_WINDOW", "android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE"],
    allowBackup: false, // sign-in details and family photos must not end up in a device backup
  },
  plugins: [
    "expo-router", "expo-secure-store", "expo-font", "expo-image", "@react-native-community/datetimepicker",
    ["expo-splash-screen", { image: "./assets/splash.png", imageWidth: 180, backgroundColor: "#F7F7F8", dark: { backgroundColor: "#000000" } }],
    ["expo-audio", { microphonePermission: "Elora uses the microphone for calls, voice messages, stories and talking to April." }],
    ["expo-image-picker", { photosPermission: "Elora only sees the photos you pick.", cameraPermission: "Elora uses the camera for video calls and photos you take." }],
    ["expo-notifications", { icon: "./assets/notification.png", color: "#C2185B" }],
    ["@livekit/react-native-expo-plugin", { android: { audioType: "communication" } }], "@config-plugins/react-native-webrtc",
    // Plain http is for a development server on your own machine or network.
    ["expo-build-properties", { android: { usesCleartextTraffic: !production, minSdkVersion: 26 } }],
  ],
  experiments: { typedRoutes: false },
} satisfies ExpoConfig;
