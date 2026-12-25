import { Tabs } from "expo-router";
import { House, MessageCircle, Network, UserRound, type LucideIcon } from "lucide-react-native";
import { useEffect } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Sparkle } from "@/components/marks";
import { face, useC } from "@/components/ui";
import { useConversations, useT } from "@/lib/data";
/** The open tab's icon springs up a little, like an icon in a dock. */
function Lift({ on, children }: { on: boolean; children: React.ReactNode }) {
  const s = useSharedValue(on ? 1 : 0), still = useReducedMotion();
  useEffect(() => { s.value = still ? 0 : withSpring(on ? 1 : 0, { mass: 0.5, stiffness: 260, damping: 13 }); }, [on, still, s]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: -3 * s.value }, { scale: 1 + 0.18 * s.value }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}
const icon = (I: LucideIcon) => function TabIcon({ color, focused }: { color: unknown; focused: boolean }) { return <Lift on={focused}><I size={24} color={color as string} /></Lift>; };
export default function Layout() {
  const c = useC(), t = useT(), edge = useSafeAreaInsets(), unread = (useConversations().data ?? []).reduce((n, x) => n + (x.muted ? 0 : x.unread), 0);
  const label = (s: string) => ({ title: t(s), tabBarAccessibilityLabel: t(s), tabBarLabelStyle: { fontFamily: face(t(s), 600), fontSize: 13 } });
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}><Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.bg }, tabBarActiveTintColor: c.primary, tabBarInactiveTintColor: c.muted, tabBarHideOnKeyboard: true, tabBarAllowFontScaling: false, tabBarStyle: { backgroundColor: c.surface, borderColor: c.line, borderTopColor: c.line, borderWidth: 1, borderTopWidth: 1, borderRadius: 24, marginHorizontal: 14, marginTop: 6, marginBottom: edge.bottom + 10, height: 68, paddingTop: 7, paddingBottom: 6, elevation: 10, shadowColor: "#1C1033" } }}>
      <Tabs.Screen name="index" options={{ ...label("Home"), tabBarIcon: icon(House) }} />
      <Tabs.Screen name="roots" options={{ ...label("Roots"), tabBarIcon: icon(Network) }} />
      <Tabs.Screen name="april" options={{ ...label("April"), tabBarIcon: ({ focused }) => <View style={{ marginTop: -26 }}><Lift on={focused}><View style={{ width: 56, height: 56, borderRadius: 28, borderWidth: 4, borderColor: c.surface, backgroundColor: c.fill, alignItems: "center", justifyContent: "center" }}><Sparkle size={28} color={c.onPrimary} /></View></Lift></View> }} />
      <Tabs.Screen name="messages" options={{ ...label("Chats"), tabBarIcon: icon(MessageCircle), tabBarBadge: unread || undefined, tabBarBadgeStyle: { backgroundColor: c.fill, color: c.onPrimary } }} />
      <Tabs.Screen name="profile" options={{ ...label("Profile"), tabBarIcon: icon(UserRound) }} />
    </Tabs></View>
  );
}
