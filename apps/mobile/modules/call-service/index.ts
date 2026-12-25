import { requireOptionalNativeModule } from "expo";
interface Native { start(title: string, text: string, channel: string): void; stop(): boolean }
/** Keeps the microphone working when someone leaves the app during a call. Missing in tests. */
export const callService = requireOptionalNativeModule<Native>("CallService");
