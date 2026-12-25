import { brand } from "@elora/design-tokens";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Heart } from "@/components/marks";
import { Button, T, useC } from "@/components/ui";
export default function Welcome() {
  const router = useRouter(), edge = useSafeAreaInsets(), c = useC();
  return <View style={{ flex: 1, backgroundColor: brand.deep, paddingTop: edge.top, overflow: "hidden" }}><StatusBar style="light" /><View style={{ position: "absolute", top: -40, right: -110, opacity: 0.35 }}><Heart size={460} color="#2F1766" people="#21104A" /></View>
    <View style={{ flex: 1, justifyContent: "flex-end", padding: 28, gap: 14 }}><Heart size={68} color="#fff" people="#7C3AED" /><T heading size={52} weight={700} style={{ color: "#fff" }}>Elora</T><T size={25} weight={500} style={{ color: "#fff" }}>Closer hearts. Timeless bonds.</T><T size={18} style={{ color: "#CFC2F5" }}>A private home for your whole family, near and far.</T></View>
    <View style={{ backgroundColor: c.bg, padding: 24, paddingBottom: edge.bottom + 24, gap: 12 }}><Button title="Create your account" onPress={() => router.push("/signup")} /><Button title="Sign in" tone="soft" onPress={() => router.push("/signin")} /></View></View>;
}
