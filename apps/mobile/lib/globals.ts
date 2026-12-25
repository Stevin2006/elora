import { registerGlobals } from "@livekit/react-native";
import { setIsAudioActiveAsync } from "expo-audio";
/** Must load before anything that uses WebRTC. */
registerGlobals();
void setIsAudioActiveAsync(true);
