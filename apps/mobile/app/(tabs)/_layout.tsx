import { Tabs } from "expo-router";
import { House, MessageCircle, Network, UserRound, type LucideIcon } from "lucide-react-native";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Kolam } from "@/components/kolam";
import { face, useC } from "@/components/ui";
import { useConversations, useT } from "@/lib/data";
const icon = (I: LucideIcon) => function TabIcon({ color }: { color: unknown }) { return <I size={24} color={color as string} />; };
export default function Layout() {
  const c = useC(), t = useT(), edge = useSafeAreaInsets(), unread = (useConversations().data ?? []).reduce((n, x) => n + (x.muted ? 0 : x.unread), 0);
  const label = (s: string) => ({ title: t(s), tabBarAccessibilityLabel: t(s), tabBarLabelStyle: { fontFamily: face(t(s), 600), fontSize: 13 } });
  return (
    <Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.bg }, tabBarActiveTintColor: c.primary, tabBarInactiveTintColor: c.muted, tabBarHideOnKeyboard: true, tabBarAllowFontScaling: false, tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.line, borderTopWidth: StyleSheet.hairlineWidth, height: 66 + edge.bottom, paddingTop: 6 } }}>
      <Tabs.Screen name="index" options={{ ...label("Home"), tabBarIcon: icon(House) }} />
      <Tabs.Screen name="roots" options={{ ...label("Roots"), tabBarIcon: icon(Network) }} />
      <Tabs.Screen name="april" options={{ ...label("April"), tabBarIcon: () => <View style={{ width: 60, height: 60, borderRadius: 30, marginTop: -30, backgroundColor: c.primary, borderWidth: 4, borderColor: c.surface, alignItems: "center", justifyContent: "center" }}><Kolam size={38} weight={6} color={c.onPrimary} dots={c.onPrimary} /></View> }} />
      <Tabs.Screen name="messages" options={{ ...label("Messages"), tabBarIcon: icon(MessageCircle), tabBarBadge: unread || undefined, tabBarBadgeStyle: { backgroundColor: c.primary, color: c.onPrimary } }} />
      <Tabs.Screen name="profile" options={{ ...label("Profile"), tabBarIcon: icon(UserRound) }} />
    </Tabs>
  );
}
