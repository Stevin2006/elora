import { brand } from "@elora/design-tokens";
import { ApiFailure } from "@elora/api-client";
import { avatarColours, dark, light, radius, type Palette } from "@elora/design-tokens";
import { initials } from "@elora/core";
import DateTimePicker from "@react-native-community/datetimepicker";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { ArrowLeft, Check, ChevronDown, X, type LucideIcon } from "lucide-react-native";
import { useEffect, useRef, useState, type ComponentRef, type ReactNode, type Ref } from "react";
import { ActivityIndicator, Animated, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, useAnimatedValue, useColorScheme, View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { create } from "zustand";
import { say, useToast } from "@/lib/data";
import { closeProblem, problem, useProblems } from "@/lib/problem";
import { Heart } from "./marks";

// ---- theme
export type ThemeChoice = "system" | "light" | "dark";
const useChoice = create<{ theme: ThemeChoice }>(() => ({ theme: "system" }));
export const loadTheme = async () => { const t = await SecureStore.getItemAsync("elora.theme").catch(() => null); if (t === "light" || t === "dark") useChoice.setState({ theme: t }); };
export const setTheme = (theme: ThemeChoice) => { useChoice.setState({ theme }); void SecureStore.setItemAsync("elora.theme", theme); };
export const useThemeChoice = () => useChoice((s) => s.theme);
export function useC(): Palette & { isDark: boolean } {
  const chosen = useChoice((s) => s.theme), system = useColorScheme(), isDark = (chosen === "system" ? system : chosen) === "dark";
  return { ...(isDark ? dark : light), isDark };
}

// ---- text: Mukta and its Tamil sister for reading; Arima for large titles. Manjari (Malayalam) has two weights, Arima has no Devanagari.
const WEIGHT = { 400: "400Regular", 500: "500Medium", 600: "600SemiBold", 700: "700Bold" } as const;
export type Weight = keyof typeof WEIGHT;
const script = (s: string) => (/[\u0B80-\u0BFF]/.test(s) ? "Tamil" : /[\u0D00-\u0D7F]/.test(s) ? "Malayalam" : /[\u0900-\u097F]/.test(s) ? "Devanagari" : "Latin");
export const face = (s: string, w: Weight = 400) => { const x = script(s); return x === "Malayalam" ? `Manjari_${w >= 600 ? "700Bold" : "400Regular"}` : `${x === "Tamil" ? "MuktaMalar" : "Mukta"}_${WEIGHT[w]}`; };
const titleFace = (s: string) => (script(s) === "Devanagari" ? "Mukta_700Bold" : "Arima_700Bold");
const flat = (n: ReactNode): string => (typeof n === "string" || typeof n === "number" ? String(n) : Array.isArray(n) ? n.map(flat).join("") : "");
export interface TProps { children: ReactNode; size?: number; weight?: Weight; color?: keyof Palette; lines?: number; style?: StyleProp<TextStyle>; heading?: boolean; onPress?: () => void; selectable?: boolean; live?: boolean }
export function T({ children, size = 17, weight = 400, color = "text", lines, style, heading, onPress, selectable, live }: TProps) {
  const c = useC();
  return <Text accessibilityRole={heading ? "header" : onPress ? "link" : undefined} accessibilityLiveRegion={live ? "polite" : undefined} onPress={onPress} selectable={selectable} numberOfLines={lines} maxFontSizeMultiplier={1.8} style={[{ fontFamily: weight === 700 && size >= 22 ? titleFace(flat(children)) : face(flat(children), weight), fontSize: size, lineHeight: Math.round(size * (size > 22 ? 1.22 : 1.42)), color: c[color] }, style]}>{children}</Text>;
}
export const H = (p: TProps) => <T size={21} weight={700} heading {...p} />;

// ---- layout
export const Row = ({ children, gap = 12, style }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) => <View style={[{ flexDirection: "row", alignItems: "center", gap }, style]}>{children}</View>;
export function Card({ children, onPress, tone, style, label }: { children: ReactNode; onPress?: () => void; tone?: "tint" | "sunken"; style?: StyleProp<ViewStyle>; label?: string }) {
  const c = useC(), box: ViewStyle = { backgroundColor: tone ? c[tone] : c.surface, borderRadius: radius.card, padding: 18, gap: 10, borderWidth: tone ? 0 : StyleSheet.hairlineWidth, borderColor: c.line };
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [box, pressed && { opacity: 0.75 }, style]}>{children}</Pressable> : <View style={[box, style]}>{children}</View>;
}
export function Screen({ title, intro, back, actions, children, onRefresh, bare, footer, scrollRef }: { title?: string; intro?: string; back?: boolean; actions?: ReactNode; children: ReactNode; onRefresh?: () => Promise<unknown>; bare?: boolean; footer?: ReactNode; scrollRef?: Ref<ScrollView> }) {
  const c = useC(), edge = useSafeAreaInsets(), router = useRouter(), [busy, setBusy] = useState(false);
  const head = (title || back || actions) && <Row gap={4} style={{ paddingHorizontal: back ? 8 : 20, paddingTop: 10, paddingBottom: 8, minHeight: 60 }}>
    {back && <IconBtn label="Back" icon={ArrowLeft} onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />}
    <View style={{ flex: 1 }}>{!!title && <T heading weight={700} size={back ? 22 : 30} lines={2}>{title}</T>}</View>{actions}</Row>;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: edge.top }}>{head}
      {bare ? children : <KeyboardAwareScrollView ref={scrollRef as never} bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 36 + (footer ? 0 : edge.bottom), gap: 18 }}
        refreshControl={onRefresh ? <RefreshControl refreshing={busy} tintColor={c.primary} colors={[c.primary]} progressBackgroundColor={c.surface} onRefresh={async () => { setBusy(true); try { await onRefresh(); } finally { setBusy(false); } }} /> : undefined}>
        {!!intro && <T color="muted">{intro}</T>}{children}</KeyboardAwareScrollView>}{footer}</View>
  );
}

// ---- controls
type Tone = "solid" | "soft" | "quiet" | "danger";
export function Button({ title, icon: Icon, onPress, tone = "solid", busy, disabled, small, style }: { title: string; icon?: LucideIcon; onPress?: () => void; tone?: Tone; busy?: boolean; disabled?: boolean; small?: boolean; style?: StyleProp<ViewStyle> }) {
  const c = useC(), off = disabled || busy;
  const [bg, fg] = { solid: [c.fill, c.onPrimary], soft: [c.tint, c.onTint], quiet: ["transparent", c.primary], danger: [c.isDark ? "#36161A" : "#FBE8E8", c.error] }[tone] as [string, string];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: !!off, busy: !!busy }} disabled={off} onPress={onPress} hitSlop={small ? 4 : 0}
      style={({ pressed }) => [{ minHeight: small ? 42 : 50, borderRadius: radius.control, backgroundColor: bg, paddingHorizontal: small ? 14 : 20, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, opacity: off ? 0.5 : pressed ? 0.8 : 1 }, style]}>
      {busy ? <ActivityIndicator size="small" color={fg} /> : Icon && <Icon size={small ? 18 : 20} color={fg} />}
      <Text maxFontSizeMultiplier={1.5} numberOfLines={1} style={{ fontFamily: face(title, 600), fontSize: small ? 16 : 17, color: fg, flexShrink: 1 }}>{title}</Text>
    </Pressable>
  );
}
export function IconBtn({ label, icon: Icon, onPress, disabled, tone, size = 23, fill }: { label: string; icon: LucideIcon; onPress?: () => void; disabled?: boolean; tone?: "solid" | "soft"; size?: number; fill?: boolean }) {
  const c = useC(), fg = tone === "solid" ? c.onPrimary : tone === "soft" ? c.onTint : c.muted;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: tone === "solid" ? c.fill : tone === "soft" ? c.tint : pressed ? c.sunken : "transparent", opacity: disabled ? 0.45 : 1 })}><Icon size={size} color={fg} fill={fill ? fg : "none"} /></Pressable>;
}
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: ReactNode }) {
  return <View style={{ gap: 6 }}><T weight={600}>{label}</T>{children}{error ? <T size={15} color="error" live>{error}</T> : !!hint && <T size={15} color="muted">{hint}</T>}</View>;
}
export function Input({ style, ref, ...p }: TextInputProps & { ref?: Ref<ComponentRef<typeof TextInput>> }) {
  const c = useC(), [on, setOn] = useState(false);
  return <TextInput ref={ref} placeholderTextColor={c.muted} selectionColor={c.primary} maxFontSizeMultiplier={1.6} {...p} onFocus={(e) => { setOn(true); p.onFocus?.(e); }} onBlur={(e) => { setOn(false); p.onBlur?.(e); }}
    style={[{ minHeight: p.multiline ? 104 : 50, borderRadius: radius.control, borderWidth: on ? 2 : 1, borderColor: on ? c.primary : c.line, backgroundColor: c.surface, paddingHorizontal: 14, paddingVertical: 11, textAlignVertical: p.multiline ? "top" : "center", fontFamily: face(p.value || p.placeholder || ""), fontSize: 17, color: c.text }, style]} />;
}
export function Pick<V extends string>({ label, value, options, onChange }: { label: string; value: V; options: readonly (readonly [V, string])[]; onChange: (v: V) => void }) {
  const c = useC(), [open, setOpen] = useState(false), now = options.find(([v]) => v === value)?.[1] ?? "Choose";
  return <><Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${now}`} onPress={() => setOpen(true)} style={{ minHeight: 50, borderRadius: radius.control, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 8 }}><T lines={1} style={{ flex: 1 }}>{now}</T><ChevronDown size={20} color={c.muted} /></Pressable>
    <Sheet open={open} onClose={() => setOpen(false)} title={label}><View>{options.map(([v, n]) => <Pressable key={v} accessibilityRole="radio" accessibilityState={{ checked: v === value }} onPress={() => { onChange(v); setOpen(false); }} style={{ minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12 }}><T weight={v === value ? 600 : 400} style={{ flex: 1 }}>{n}</T>{v === value && <Check size={21} color={c.primary} />}</Pressable>)}</View></Sheet></>;
}
export function Chips<V extends string>({ value, options, onChange, label }: { value: V; options: readonly (readonly [V, string])[]; onChange: (v: V) => void; label: string }) {
  const c = useC();
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={label} style={{ flexGrow: 0, marginHorizontal: -20 }} contentContainerStyle={{ gap: 6, paddingHorizontal: 20 }}>{options.map(([v, n]) => <Pressable key={v} accessibilityRole="radio" accessibilityState={{ checked: v === value }} onPress={() => onChange(v)} hitSlop={3} style={{ minHeight: 42, borderRadius: radius.control, paddingHorizontal: 14, justifyContent: "center", backgroundColor: v === value ? c.tint : "transparent" }}><T size={16} weight={600} color={v === value ? "onTint" : "muted"}>{n}</T></Pressable>)}</ScrollView>;
}
export function Toggle({ label, hint, value, onChange, disabled }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const c = useC();
  return <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityHint={hint} accessibilityState={{ checked: value, disabled: !!disabled }} disabled={disabled} onPress={() => onChange(!value)} style={{ flexDirection: "row", alignItems: "center", gap: 16, paddingVertical: 11, opacity: disabled ? 0.55 : 1 }}>
    <View style={{ flex: 1 }}><T weight={600}>{label}</T>{!!hint && <T size={15.5} color="muted">{hint}</T>}</View>
    <View style={{ width: 52, height: 30, borderRadius: 15, padding: 3, backgroundColor: value ? c.fill : c.isDark ? "#504E57" : "#B3B1BA", alignItems: value ? "flex-end" : "flex-start" }}><View style={{ width: 24, height: 24, borderRadius: 18, backgroundColor: "#fff" }} /></View></Pressable>;
}
export function DateField({ label, value, onChange, time, max }: { label: string; value: Date | null; onChange: (d: Date) => void; time?: boolean; max?: Date }) {
  const c = useC(), [mode, setMode] = useState<"date" | "time" | null>(null);
  const box = (m: "date" | "time", text: string) => <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${m}: ${text}`} onPress={() => setMode(m)} style={{ flex: 1, minHeight: 50, borderRadius: radius.control, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface, paddingHorizontal: 14, justifyContent: "center" }}><T color={value ? "text" : "muted"}>{text}</T></Pressable>;
  return <Field label={label}><Row>{box("date", value ? value.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : "Choose a date")}{time && box("time", value ? value.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "Choose a time")}</Row>
    {mode && <DateTimePicker value={value ?? new Date(1990, 0, 1)} mode={mode} maximumDate={max} onChange={(e, d) => { setMode(null); if (e.type === "set" && d) onChange(d); }} />}</Field>;
}
export const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// ---- feedback
export function Avatar({ id, name, url, size = 44, faded }: { id: string; name: string; url?: string | null; size?: number; faded?: boolean }) {
  const [bg, fg] = avatarColours(id), shape = { width: size, height: size, borderRadius: size / 2, opacity: faded ? 0.6 : 1 }, i = initials(name);
  return url ? <Image source={{ uri: url, cacheKey: url.split("?")[0] }} style={shape} accessible={false} transition={150} /> : <View accessible={false} importantForAccessibility="no-hide-descendants" style={[shape, { backgroundColor: bg, alignItems: "center", justifyContent: "center" }]}><Text allowFontScaling={false} style={{ fontFamily: face(i, 600), fontSize: size * 0.36, color: fg }}>{i}</Text></View>;
}
export const Badge = ({ children }: { children: string }) => { const c = useC(); return <View style={{ backgroundColor: c.tint, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, alignSelf: "flex-start" }}><T size={14.5} weight={600} color="onTint">{children}</T></View>; };
export function Notice({ title, children, error }: { title?: string; children?: ReactNode; error?: boolean }) {
  const c = useC();
  return <View accessibilityRole={error ? "alert" : undefined} style={{ backgroundColor: error ? (c.isDark ? "#36161A" : "#FBE8E8") : c.tint, borderRadius: radius.card, padding: 15, gap: 3 }}>{!!title && <T weight={600} color={error ? "error" : "onTint"}>{title}</T>}{typeof children === "string" || Array.isArray(children) ? <T size={16} color={error ? "error" : "onTint"}>{children}</T> : children}</View>;
}
export const Empty = ({ title, children, action }: { title: string; children?: string; action?: ReactNode }) => <View style={{ alignItems: "center", gap: 12, paddingVertical: 48, paddingHorizontal: 20 }}><Heart size={72} /><H style={{ textAlign: "center" }}>{title}</H>{!!children && <T color="muted" style={{ textAlign: "center" }}>{children}</T>}{action}</View>;
export function Skeleton({ height = 90, style }: { height?: number; style?: StyleProp<ViewStyle> }) {
  const c = useC(), v = useAnimatedValue(0.5);
  useEffect(() => { const a = Animated.loop(Animated.sequence([Animated.timing(v, { toValue: 1, duration: 750, useNativeDriver: true }), Animated.timing(v, { toValue: 0.5, duration: 750, useNativeDriver: true })])); a.start(); return () => a.stop(); }, [v]);
  return <Animated.View accessibilityLabel="Loading" style={[{ height, borderRadius: radius.card, backgroundColor: c.line, opacity: v }, style]} />;
}
/** Says why in the pop-up, and leaves a quiet way to try again where the content would have been. */
function LoadFailed({ error, retry }: { error: unknown; retry: () => void }) {
  const again = useRef(retry);
  useEffect(() => { again.current = retry; }, [retry]);
  // A 401 means the session ended, and the sign-in screen takes over.
  useEffect(() => { if (!(error instanceof ApiFailure && error.status === 401)) problem(say(error), { title: "This couldn't be loaded", action: { label: "Try again", run: () => again.current() } }); }, [error]);
  return <Row style={{ paddingVertical: 10 }}><T color="muted" style={{ flex: 1 }}>This couldn't be loaded.</T><Button small tone="soft" title="Try again" onPress={retry} /></Row>;
}
interface Q<D> { data?: D; error: unknown; refetch: () => unknown }
export function Loaded<D>({ query, children, loading }: { query: Q<D>; children: (d: D) => ReactNode; loading?: ReactNode }) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.error) return <LoadFailed error={query.error} retry={() => void query.refetch()} />;
  return <>{loading ?? <View style={{ gap: 12 }}><Skeleton /><Skeleton /><Skeleton /></View>}</>;
}
export function Sheet({ open, onClose, title, intro, children }: { open: boolean; onClose: () => void; title: string; intro?: string; children: ReactNode }) {
  const c = useC(), edge = useSafeAreaInsets();
  return <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
    <Pressable accessibilityLabel="Close" onPress={onClose} style={{ flex: 1, minHeight: edge.top + 40, backgroundColor: "rgba(0,0,0,.5)" }} />
    <View accessibilityViewIsModal style={{ maxHeight: "88%", backgroundColor: c.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, marginTop: -16 }}>
      <Row style={{ paddingLeft: 22, paddingRight: 10, paddingTop: 12 }}><H style={{ flex: 1 }} lines={2}>{title}</H><IconBtn label="Close" icon={X} onPress={onClose} /></Row>
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 22, paddingBottom: edge.bottom + 22, paddingTop: 6, gap: 15 }}>{!!intro && <T color="muted">{intro}</T>}{children}</KeyboardAwareScrollView></View></Modal>;
}
export interface Action { label: string; icon?: LucideIcon; danger?: boolean; onPress: () => void }
export function Actions({ open, onClose, title, items }: { open: boolean; onClose: () => void; title: string; items: (Action | false | null | undefined)[] }) {
  const c = useC();
  return <Sheet open={open} onClose={onClose} title={title}><View>{items.map((a) => a && <Pressable key={a.label} accessibilityRole="button" onPress={() => { onClose(); setTimeout(a.onPress, 250); }} style={{ minHeight: 54, flexDirection: "row", alignItems: "center", gap: 14 }}>{a.icon && <a.icon size={22} color={a.danger ? c.error : c.muted} />}<T weight={500} color={a.danger ? "error" : "text"}>{a.label}</T></Pressable>)}</View></Sheet>;
}
export const Confirm = ({ open, onClose, title, text, action, busy, onYes }: { open: boolean; onClose: () => void; title: string; text: string; action: string; busy?: boolean; onYes: () => void }) => <Sheet open={open} onClose={onClose} title={title}><T>{text}</T><Button title={action} tone="danger" busy={busy} onPress={onYes} /><Button title="Cancel" tone="soft" onPress={onClose} /></Sheet>;
/** Short notes at the bottom, and the one place problems are shown: a small box over the screen that stays until it's closed. */
export function Toaster() {
  const { text, n } = useToast(), edge = useSafeAreaInsets(), c = useC();
  useEffect(() => { if (!text) return; const t = setTimeout(() => useToast.setState({ text: null }), 2800); return () => clearTimeout(t); }, [text, n]);
  return <>{!!text && <View pointerEvents="none" style={{ position: "absolute", left: 20, right: 20, bottom: edge.bottom + 96, alignItems: "center" }}><View style={{ backgroundColor: c.text, borderRadius: radius.control, paddingHorizontal: 16, paddingVertical: 11 }}><Text accessibilityLiveRegion="polite" style={{ fontFamily: face(text, 500), fontSize: 16.5, color: c.bg }}>{text}</Text></View></View>}<ProblemPopup /></>;
}
function ProblemPopup() {
  const c = useC(), p = useProblems((s) => s.list[0]);
  const row = (label: string, onPress: () => void, main: boolean) => <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ minHeight: 50, alignItems: "center", justifyContent: "center", borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line, backgroundColor: pressed ? c.sunken : "transparent" })}><T weight={main ? 700 : 400} color={main && p?.action ? "primary" : "text"}>{label}</T></Pressable>;
  return <Modal visible={!!p} transparent animationType="fade" onRequestClose={closeProblem} statusBarTranslucent navigationBarTranslucent>
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 28, backgroundColor: "rgba(0,0,0,.55)" }}>{p && <View accessibilityViewIsModal accessibilityRole="alert" style={{ width: "100%", maxWidth: 340, borderRadius: 16, overflow: "hidden", backgroundColor: c.surface }}>
      <View style={{ paddingHorizontal: 24, paddingTop: 24, paddingBottom: 20, gap: 6 }}><T heading live size={20} weight={700} style={{ textAlign: "center" }}>{p.title ?? "That didn't work"}</T><T color="muted" style={{ textAlign: "center" }}>{p.text}</T></View>
      {p.action && row(p.action.label, () => { const { run } = p.action!; closeProblem(); run(); }, true)}{row("Close", closeProblem, !p.action)}</View>}</View></Modal>;
}
