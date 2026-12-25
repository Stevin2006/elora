import { brand, kolam } from "@elora/design-tokens";
import { useEffect } from "react";
import Animated, { cancelAnimation, Easing, useAnimatedProps, useReducedMotion, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import Svg, { Circle, Path } from "react-native-svg";
import { useC } from "./ui";
const Line = Animated.createAnimatedComponent(Path), LENGTH = 470;
/** April's mark. While she's thinking, the line is drawn again and again, the way a kolam is laid by hand. */
export function Kolam({ size = 40, weight = 5, thinking, color, dots = brand.turmeric }: { size?: number; weight?: number; thinking?: boolean; color?: string; dots?: string }) {
  const c = useC(), t = useSharedValue(0), still = useReducedMotion();
  useEffect(() => { if (thinking && !still) t.value = withRepeat(withTiming(1, { duration: 2200, easing: Easing.inOut(Easing.quad) }), -1, true); else { cancelAnimation(t); t.value = withTiming(0, { duration: 250 }); } }, [thinking, still, t]);
  const drawn = useAnimatedProps(() => ({ strokeDashoffset: t.value * LENGTH }));
  return <Svg width={size} height={size} viewBox="0 0 100 100" accessible={false}>{kolam.dots.map(([x, y]) => <Circle key={`${x}${y}`} cx={x} cy={y} r={weight * 0.75} fill={dots} />)}<Line d={kolam.path} fill="none" stroke={color ?? c.primary} strokeWidth={weight} strokeLinecap="round" strokeDasharray={LENGTH} animatedProps={drawn} /></Svg>;
}
