/** Renders the real screens against a running Elora API with demo data (see docs/TESTING.md). */
const preset = require("jest-expo/android/jest-preset");
module.exports = {
  ...preset,
  setupFiles: ["<rootDir>/test/before.js", ...preset.setupFiles], // first, before the preset replaces fetch
  setupFilesAfterEnv: ["./test/setup.ts"],
  moduleNameMapper: { ...preset.moduleNameMapper, "^@/(.*)$": "<rootDir>/$1", "^react-native-reanimated/mock$": "<rootDir>/test/reanimated.js", "^lucide-react-native$": "<rootDir>/node_modules/lucide-react-native/dist/cjs/lucide-react-native.js" },
  // pnpm keeps packages under node_modules/.pnpm/<name>/node_modules/<name>, so match the last folder.
  transformIgnorePatterns: ["node_modules/(?!.*node_modules/)(?!((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|@livekit/.*|livekit-client|@testing-library/.*|lucide-react-native|standard-navigation|react-navigation|@react-navigation/.*))"],
  testMatch: ["<rootDir>/test/**/*.test.tsx"],
  testTimeout: 30000,
};
