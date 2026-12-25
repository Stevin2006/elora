import { registerGlobals } from "@livekit/react-native";
import { LogLevel, setLogLevel } from "livekit-client";
import { setIsAudioActiveAsync } from "expo-audio";
/** Must load before anything that uses WebRTC. */
registerGlobals();
setLogLevel(LogLevel.warn); // its everyday messages would fill the phone's log with call details
void setIsAudioActiveAsync(true);
