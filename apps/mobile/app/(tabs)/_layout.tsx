import { Tabs } from "expo-router";
import { BookHeart, House, MessageCircle, Network, type LucideIcon } from "lucide-react-native";
import { useEffect } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Marigold } from "@/components/garland";
import { Sparkle } from "@/components/marks";
import { face, useC } from "@/components/ui";
import { useConversations, useT } from "@/lib/data";
/** A marigold settles above the open tab, like on the garland at home. */
function Mark({ on, children }: { on: boolean; children: React.ReactNode }) {
  const s = useSharedValue(on ? 1 : 0), still = useReducedMotion();
  useEffect(() => { s.value = still ? Number(on) : withSpring(on ? 1 : 0, { mass: 0.5, stiffness: 260, damping: 16 }); }, [on, still, s]);
  const style = useAnimatedStyle(() => ({ opacity: s.value, transform: [{ scale: s.value }] }));
  return <View style={{ alignItems: "center", justifyContent: "center", height: 36 }}><Animated.View style={[{ position: "absolute", top: -16 }, style]}><Marigold size={16} /></Animated.View>{children}</View>;
}
const icon = (I: LucideIcon) => function TabIcon({ color, focused }: { color: unknown; focused: boolean }) { return <Mark on={focused}><I size={25} color={color as string} strokeWidth={focused ? 2.4 : 1.9} /></Mark>; };
export default function Layout() {
  const c = useC(), t = useT(), edge = useSafeAreaInsets(), unread = (useConversations().data ?? []).reduce((n, x) => n + (x.muted ? 0 : x.unread), 0);
  const label = (s: string) => ({ title: t(s), tabBarAccessibilityLabel: t(s), tabBarLabelStyle: { fontFamily: face(t(s), 600), fontSize: 13 } });
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}><Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.bg }, tabBarActiveTintColor: c.primary, tabBarInactiveTintColor: c.muted, tabBarHideOnKeyboard: true, tabBarAllowFontScaling: false, tabBarStyle: { backgroundColor: c.bg, borderTopColor: c.line, borderTopWidth: 1, height: 70 + edge.bottom, paddingTop: 8, paddingBottom: edge.bottom + 6, elevation: 0 } }}>
      <Tabs.Screen name="index" options={{ ...label("Home"), tabBarIcon: icon(House) }} />
      <Tabs.Screen name="messages" options={{ ...label("Chats"), tabBarIcon: icon(MessageCircle), tabBarBadge: unread || undefined, tabBarBadgeStyle: { backgroundColor: c.fill, color: c.onPrimary } }} />
      <Tabs.Screen name="april" options={{ ...label("April"), tabBarIcon: ({ focused }) => <Mark on={focused}><View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: focused ? c.fill : c.tint, alignItems: "center", justifyContent: "center" }}><Sparkle size={22} color={focused ? c.onPrimary : c.primary} /></View></Mark> }} />
      <Tabs.Screen name="roots" options={{ ...label("Family"), tabBarIcon: icon(Network) }} />
      <Tabs.Screen name="heritage" options={{ ...label("Memories"), tabBarIcon: icon(BookHeart) }} />
    </Tabs></View>
  );
}
