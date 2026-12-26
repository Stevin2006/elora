import { brand } from "@elora/design-tokens";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TryDemo } from "@/components/demo";
import { Strands } from "@/components/garland";
import { Heart } from "@/components/marks";
import { Button, Row, T, useC } from "@/components/ui";
export default function Welcome() {
  const router = useRouter(), { width, height } = useWindowDimensions(), edge = useSafeAreaInsets(), c = useC();
  return <View style={{ flex: 1, backgroundColor: brand.deep, overflow: "hidden" }}><StatusBar style="light" /><View style={{ position: "absolute", top: 0, left: 0 }}><Strands width={width} height={height * 0.42} /></View>
    <View style={{ flex: 1, justifyContent: "flex-end", padding: 28, gap: 12 }}><Row gap={12}><Heart size={48} color="#fff" people={brand.deep} /><T heading size={34} weight={700} style={{ color: "#fff" }}>Elora</T></Row><T size={30} weight={700} style={{ color: "#fff" }}>{"Closer hearts.\nTimeless bonds."}</T><T size={18} style={{ color: "#F6D3E1" }}>A private home for your whole family, near and far.</T></View>
    <View style={{ backgroundColor: c.bg, padding: 24, paddingBottom: edge.bottom + 24, gap: 12 }}><Button title="Create your account" onPress={() => router.push("/signup")} /><Button title="Sign in" tone="soft" onPress={() => router.push("/signin")} /><TryDemo /></View></View>;
}
