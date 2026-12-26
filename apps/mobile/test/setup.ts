/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-explicit-any */
// Only phone hardware is replaced here. Screens, navigation, data and the network are the real thing.
require("expo"); // installs its own network tools first, so Node's replace them
Object.assign(globalThis, (globalThis as any).__real);
jest.mock("expo-secure-store", () => { const box: Record<string, string> = {}; return { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1, getItemAsync: async (k: string) => box[k] ?? null, setItemAsync: async (k: string, v: string) => { box[k] = v; }, deleteItemAsync: async (k: string) => { delete box[k]; } }; });
jest.mock("expo-audio", () => ({
  RecordingPresets: { HIGH_QUALITY: {} }, AudioModule: { AudioStream: class {} }, setAudioModeAsync: async () => undefined, setIsAudioActiveAsync: async () => undefined, requestRecordingPermissionsAsync: async () => ({ granted: false }),
  useAudioPlayer: () => ({ play() {}, pause() {}, seekTo: async () => undefined }), useAudioPlayerStatus: () => ({ playing: false, currentTime: 0, duration: 0 }), useAudioRecorder: () => ({ uri: null }), useAudioRecorderState: () => ({ isRecording: false, durationMillis: 0 }), createAudioPlayer: () => ({}),
}));
jest.mock("@livekit/react-native", () => ({ registerGlobals: () => undefined, AudioSession: {}, VideoTrack: () => null }));
jest.mock("react-native-audio-api", () => ({ AudioContext: class {} }));
jest.mock("react-native-keyboard-controller", () => require("react-native-keyboard-controller/jest"));
jest.mock("expo-video", () => ({ useVideoPlayer: () => ({}), VideoView: () => null }));
jest.mock("@/lib/push", () => ({ nowOpen: () => undefined, registerPush: async () => null, onPushTap: () => () => undefined }));
jest.mock("@react-native-community/datetimepicker", () => ({ __esModule: true, default: () => null }));
jest.mock("expo-notifications", () => ({ getPermissionsAsync: async () => ({ granted: false, canAskAgain: false }), requestPermissionsAsync: async () => ({ granted: false }) }));
jest.mock("@livekit/react-native-webrtc", () => ({ mediaDevices: {}, permissions: {} }));
