import { brand } from "@elora/design-tokens";
import { beyond, CARD, kinLines, kinName, layout } from "@elora/core";
import type { Tree, TreeNode } from "@elora/shared-types";
import { useEffect, useMemo, useState } from "react";
import { Pressable, View, type LayoutChangeEvent } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withDecay, withTiming } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { Maximize, Minus, Plus } from "lucide-react-native";
import { Flower } from "./garland";
import { useLang } from "@/lib/data";
import { Avatar, IconBtn, T, useC } from "./ui";
const MIN = 0.2, MAX = 1.8, PAD = 60, clamp = (v: number) => { "worklet"; return Math.min(MAX, Math.max(MIN, v)); };
/** The family as rows of generations. Pinch or drag to move; hold someone to fold everyone beyond them. */
export function TreeMap({ tree, picked, path, hits, onPick }: { tree: Tree; picked: string | null; path: Set<string>; hits: Set<string> | null; onPick: (id: string | null) => void }) {
  const c = useC(), [folded, setFolded] = useState<string[]>([]), [box, setBox] = useState({ w: 0, h: 0 });
  const nodes = useMemo(() => { const gone = new Set(folded.flatMap((id) => [...beyond(id, tree.root_person_id, tree.nodes, tree.edges)])); return tree.nodes.filter((n) => !gone.has(n.id)); }, [tree, folded]), plan = useMemo(() => layout(nodes, tree.edges, tree.root_person_id), [nodes, tree]);
  const area = useMemo(() => { const xs = plan.placed.map((p) => p.x), ys = plan.placed.map((p) => p.y); return { left: Math.min(...xs) - CARD.w / 2 - PAD, top: Math.min(...ys) - PAD, w: Math.max(...xs) - Math.min(...xs) + CARD.w + PAD * 2, h: Math.max(...ys) - Math.min(...ys) + CARD.h + PAD * 2 }; }, [plan]);
  const x = useSharedValue(0), y = useSharedValue(0), s = useSharedValue(1), sx = useSharedValue(0), sy = useSharedValue(0), ss = useSharedValue(1), fx = useSharedValue(0), fy = useSharedValue(0);
  const view = (px: number, py: number, k: number, ms = 350) => { s.value = withTiming(k, { duration: ms }); x.value = withTiming(box.w / 2 - (px - area.left) * k, { duration: ms }); y.value = withTiming(box.h / 2 - (py - area.top) * k, { duration: ms }); };
  const fit = (ms?: number) => { if (box.w) view(area.left + area.w / 2, area.top + area.h / 2, clamp(Math.min(box.w / area.w, box.h / area.h, 1)), ms); }, at = (id: string | null) => plan.placed.find((p) => p.id === id);
  // Where to look so that the person is in view and no space is wasted above the eldest or below the youngest.
  const level = (py: number, k: number) => { const top = area.top + PAD - 16, end = area.top + area.h - PAD + 8, half = box.h / 2 / k; return end - top <= half * 2 ? (top + end) / 2 : Math.min(end - half, Math.max(top + half, py)); };
  // Start on the person themself, close enough to read; move to whoever is chosen.
  useEffect(() => { const p = at(picked ?? tree.root_person_id); if (!box.w) return; if (p && picked) view(p.x, p.y + CARD.h / 2 + box.h * 0.22, Math.max(s.value, 0.75)); else if (p) view(p.x, level(p.y + CARD.h / 2, 0.72), 0.72); else fit(0); /* eslint-disable-line */ }, [picked, box.w, tree]);
  const pan = Gesture.Pan().minDistance(6).onStart(() => { sx.value = x.value; sy.value = y.value; }).onUpdate((e) => { x.value = sx.value + e.translationX; y.value = sy.value + e.translationY; }).onEnd((e) => { x.value = withDecay({ velocity: e.velocityX, deceleration: 0.994 }); y.value = withDecay({ velocity: e.velocityY, deceleration: 0.994 }); });
  const pinch = Gesture.Pinch().onStart((e) => { ss.value = s.value; fx.value = (e.focalX - x.value) / s.value; fy.value = (e.focalY - y.value) / s.value; }).onUpdate((e) => { s.value = clamp(ss.value * e.scale); x.value = e.focalX - fx.value * s.value; y.value = e.focalY - fy.value * s.value; });
  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }, { scale: s.value }] })), zoom = (k: number) => { const to = clamp(s.value * k), r = to / s.value; s.value = withTiming(to); x.value = withTiming(box.w / 2 - (box.w / 2 - x.value) * r); y.value = withTiming(box.h / 2 - (box.h / 2 - y.value) * r); };
  return <View style={{ flex: 1, overflow: "hidden" }} onLayout={(e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
    <GestureDetector gesture={Gesture.Simultaneous(pan, pinch)}><View style={{ flex: 1 }} collapsable={false}><Animated.View style={[{ width: area.w, height: area.h, transformOrigin: "0 0" }, moved]}>
      <Svg width={area.w} height={area.h} viewBox={`${area.left} ${area.top} ${area.w} ${area.h}`} style={{ position: "absolute" }} pointerEvents="none">{plan.lines.map((l) => { const lit = l.people.filter((p) => path.has(p)).length >= 2; return <Path key={l.id} d={l.d} fill="none" stroke={lit ? c.fill : l.kind === "couple" ? brand.turmeric : c.muted} strokeWidth={lit ? 4 : l.kind === "couple" ? 3 : 2} strokeOpacity={lit || l.kind === "couple" ? 1 : path.size || hits ? 0.2 : 0.5} strokeDasharray={l.dashed ? "2 7" : undefined} strokeLinecap="round" />; })}{plan.lines.filter((l) => l.kind === "couple" && !l.routed).map((l) => { const [x1, y, x2] = l.d.match(/-?[\d.]+/g)!.map(Number) as [number, number, number]; return <Flower key={`f${l.id}`} x={(x1 + x2) / 2} y={y} size={22} />; })}</Svg>
      {plan.placed.map((p) => { const n = tree.nodes.find((z) => z.id === p.id)!, dim = hits ? !hits.has(n.id) : path.size > 0 && !path.has(n.id); return <Person key={n.id} n={n} me={n.id === tree.root_person_id} on={picked === n.id} lit={path.has(n.id) || !!hits?.has(n.id)} dim={dim} folded={folded.includes(n.id)} left={p.x - CARD.w / 2 - area.left} top={p.y - area.top} onPick={() => onPick(n.id)} onFold={() => setFolded((f) => (f.includes(n.id) ? f.filter((i) => i !== n.id) : beyond(n.id, tree.root_person_id, tree.nodes, tree.edges).size ? [...f, n.id] : f))} />; })}
    </Animated.View></View></GestureDetector>
    <View style={{ position: "absolute", left: 14, bottom: 14, flexDirection: "row", backgroundColor: c.surface, borderRadius: 26, borderWidth: 1, borderColor: c.line }}><IconBtn label="Zoom out" icon={Minus} onPress={() => zoom(0.75)} /><IconBtn label="Zoom in" icon={Plus} onPress={() => zoom(1.35)} /><IconBtn label="Fit the whole tree" icon={Maximize} onPress={() => fit()} /></View></View>;
}
function Person({ n, me, on, lit, dim, folded, left, top, onPick, onFold }: { n: TreeNode; me: boolean; on: boolean; lit: boolean; dim: boolean; folded: boolean; left: number; top: number; onPick: () => void; onFold: () => void }) {
  const c = useC(), lang = useLang(), kin = me ? "You" : kinName(n.relationship, lang);
  return <Pressable accessibilityRole="button" accessibilityLabel={`${n.name}${kin ? `, ${kin}` : ""}`} accessibilityHint={folded ? "Hold to show their branch" : "Hold to fold their branch"} onPress={onPick} onLongPress={onFold} style={{ position: "absolute", left, top, width: CARD.w, alignItems: "center", opacity: dim ? 0.35 : 1 }}><View style={{ borderRadius: 60, borderWidth: 3, padding: 3, borderColor: on ? c.primary : lit ? c.fill : "transparent", backgroundColor: c.bg }}><Avatar id={n.id} name={n.name} url={n.avatar_url} size={76} faded={n.is_deceased} /></View><T weight={600} lines={2} style={{ textAlign: "center", lineHeight: 20 }}>{n.name}</T>{(folded ? ["Branch folded"] : me ? ["You"] : kinLines(n.relationship, lang)).map((k) => <T key={k} size={15} color="muted" lines={2} style={{ textAlign: "center", lineHeight: 19 }}>{k}</T>)}</Pressable>;
}
