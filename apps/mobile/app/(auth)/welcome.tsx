import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Kolam } from "@/components/kolam";
import { Button, T, useC } from "@/components/ui";
export default function Welcome() {
  const router = useRouter(), edge = useSafeAreaInsets(), c = useC();
  return <View style={{ flex: 1, backgroundColor: "#2A1160", paddingTop: edge.top, overflow: "hidden" }}><StatusBar style="light" /><View style={{ position: "absolute", top: -40, right: -110, opacity: 0.35 }}><Kolam size={460} weight={2.2} color="#A78BFA" /></View>
    <View style={{ flex: 1, justifyContent: "flex-end", padding: 28, gap: 14 }}><Kolam size={64} color="#fff" weight={6} /><T heading size={52} weight={700} style={{ color: "#fff" }}>Elora</T><T size={25} weight={500} style={{ color: "#fff" }}>Closer hearts. Timeless bonds.</T><T size={18} style={{ color: "#D6C8FF" }}>A private home for your whole family, near and far.</T></View>
    <View style={{ backgroundColor: c.bg, borderTopLeftRadius: 32, borderTopRightRadius: 32, padding: 24, paddingBottom: edge.bottom + 24, gap: 12 }}><Button title="Create your account" onPress={() => router.push("/signup")} /><Button title="Sign in" tone="soft" onPress={() => router.push("/signin")} /></View></View>;
}
