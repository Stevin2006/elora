import "@/lib/globals";
import { AnekDevanagari_400Regular, AnekDevanagari_500Medium, AnekDevanagari_600SemiBold, AnekDevanagari_700Bold } from "@expo-google-fonts/anek-devanagari";
import { AnekLatin_400Regular, AnekLatin_500Medium, AnekLatin_600SemiBold, AnekLatin_700Bold } from "@expo-google-fonts/anek-latin";
import { AnekMalayalam_400Regular, AnekMalayalam_500Medium, AnekMalayalam_600SemiBold, AnekMalayalam_700Bold } from "@expo-google-fonts/anek-malayalam";
import { AnekTamil_400Regular, AnekTamil_500Medium, AnekTamil_600SemiBold, AnekTamil_700Bold } from "@expo-google-fonts/anek-tamil";
import { QueryClientProvider } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import { Stack, usePathname, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { useEffect } from "react";
import { View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { CallLayer } from "@/components/call";
import { LanguagePrompt } from "@/components/languages";
import { go } from "@/components/parts";
import { loadTheme, Toaster, useC } from "@/components/ui";
import { useCall } from "@/lib/call";
import { queries, useMe } from "@/lib/data";
import { startLive } from "@/lib/live";
import { nowOpen, onPushTap, registerPush } from "@/lib/push";
import { restore, useSession } from "@/lib/session";

void SplashScreen.preventAutoHideAsync();
export default function Root() {
  const [fonts, problem] = useFonts({ AnekDevanagari_400Regular, AnekDevanagari_500Medium, AnekDevanagari_600SemiBold, AnekDevanagari_700Bold, AnekLatin_400Regular, AnekLatin_500Medium, AnekLatin_600SemiBold, AnekLatin_700Bold, AnekMalayalam_400Regular, AnekMalayalam_500Medium, AnekMalayalam_600SemiBold, AnekMalayalam_700Bold, AnekTamil_400Regular, AnekTamil_500Medium, AnekTamil_600SemiBold, AnekTamil_700Bold });
  const state = useSession((s) => s.state), ready = (fonts || !!problem) && state !== "loading";
  useEffect(() => { void loadTheme().then(restore); }, []);
  useEffect(() => { if (ready) void SplashScreen.hideAsync(); }, [ready]);
  if (!ready) return null;
  return <GestureHandlerRootView style={{ flex: 1 }}><KeyboardProvider><QueryClientProvider client={queries}><Shell /></QueryClientProvider></KeyboardProvider></GestureHandlerRootView>;
}
function Shell() {
  const c = useC(), signedIn = useSession((s) => s.state) === "in", covered = useCall((s) => !!(s.incoming || (s.call && !s.minimised)));
  useEffect(() => { void SystemUI.setBackgroundColorAsync(c.bg); }, [c.bg]);
  useEffect(() => { if (!signedIn) queries.clear(); }, [signedIn]);
  return <><StatusBar style={c.isDark ? "light" : "dark"} />
    {/* While a call covers the screen, a screen reader must not read what is underneath. */}
    <View style={{ flex: 1 }} importantForAccessibility={covered ? "no-hide-descendants" : "auto"}><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, animation: "slide_from_right" }}>
      <Stack.Protected guard={!signedIn}><Stack.Screen name="(auth)" /></Stack.Protected>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" />{["onboarding", "join", "messages/[id]", "posts/[id]", "people/[id]", "call/[id]", "calls/index", "calls/[id]", "profile", "heritage/new", "heritage/[id]", "friends", "families/index", "invitations", "families/[id]", "reconnect/index", "reconnect/[id]", "echo/index", "rehearse/index", "rehearse/[id]", "events", "memories", "notifications", "search", "settings", "april/voice"].map((n) => <Stack.Screen key={n} name={n} options={n === "april/voice" ? { animation: "fade_from_bottom" } : undefined} />)}
      </Stack.Protected></Stack></View>
    {signedIn && <Signed />}<Toaster /></>;
}
function Signed() {
  const me = useMe().data, router = useRouter(), id = me?.id, path = usePathname();
  useEffect(() => nowOpen(path), [path]);
  useEffect(() => (id ? startLive(id) : undefined), [id]);
  useEffect(() => { if (me && !me.onboarded) router.replace("/onboarding"); }, [me, router]);
  useEffect(() => { if (!id) return; void registerPush().catch(() => null); return onPushTap((l) => router.push(go(l))); }, [id, router]);
  return me ? <><CallLayer me={me} />{me.onboarded && !me.languages_chosen && <LanguagePrompt />}</> : null;
}
