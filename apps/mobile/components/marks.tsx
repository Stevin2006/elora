import { heart, sparkle } from "@elora/design-tokens";
import { useEffect } from "react";
import { View } from "react-native";
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import Svg, { Circle, Path } from "react-native-svg";
import { useC } from "./ui";

/** Elora's mark: two relatives inside a heart. */
export function Heart({ size = 32, color, people = "#fff" }: { size?: number; color?: string; people?: string }) {
  const c = useC();
  return <Svg width={size} height={size} viewBox="0 0 100 100" accessible={false}><Path d={heart.outline} fill={color ?? c.fill} />{heart.heads.map(([x, y, r]) => <Circle key={x} cx={x} cy={y} r={r} fill={people} />)}{heart.bodies.map((d) => <Path key={d} d={d} fill={people} />)}</Svg>;
}
export function Sparkle({ size = 22, color }: { size?: number; color?: string }) {
  const c = useC();
  return <Svg width={size} height={size} viewBox="0 0 100 100" accessible={false}><Path d={sparkle} fill="none" stroke={color ?? c.primary} strokeWidth={9} strokeLinejoin="round" /></Svg>;
}
/** April's sparkle in a round badge. A ring turns around it while she thinks. */
export function April({ size = 40, thinking, back }: { size?: number; thinking?: boolean; back?: string }) {
  const c = useC(), t = useSharedValue(0), still = useReducedMotion();
  useEffect(() => { if (thinking && !still) t.value = withRepeat(withTiming(360, { duration: 900, easing: Easing.linear }), -1); else { cancelAnimation(t); t.value = 0; } }, [thinking, still, t]);
  const turn = useAnimatedStyle(() => ({ transform: [{ rotate: `${t.value}deg` }] }));
  return <View accessible={false} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: back ?? c.tint, alignItems: "center", justifyContent: "center" }}><Sparkle size={size * 0.56} />
    {thinking && <Animated.View style={[{ position: "absolute", top: -4, left: -4, right: -4, bottom: -4, borderRadius: size, borderWidth: 2.5, borderColor: c.primary, borderRightColor: "transparent", borderBottomColor: "transparent" }, turn]} />}</View>;
}
