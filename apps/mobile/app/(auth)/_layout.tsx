import { Stack } from "expo-router";
import { useC } from "@/components/ui";
export const unstable_settings = { anchor: "welcome" };
export default function Layout() { const c = useC(); return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}><Stack.Screen name="welcome" /><Stack.Screen name="signin" /><Stack.Screen name="signup" /></Stack>; }
