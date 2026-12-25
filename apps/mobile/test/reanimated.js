// Reanimated 4.7's own stand-in fails to load under Jest, so this covers what the app uses. Animations jump to their end.
const RN = require("react-native"), React = require("react"), same = (v) => v;
const Animated = { View: RN.View, Text: RN.Text, Image: RN.Image, ScrollView: RN.ScrollView, FlatList: RN.FlatList, createAnimatedComponent: same };
module.exports = {
  __esModule: true, default: Animated, ...Animated,
  useSharedValue: (value) => React.useRef({ value, get() { return this.value; }, set(v) { this.value = v; } }).current,
  useAnimatedStyle: (f) => f(), useAnimatedProps: (f) => f(), useReducedMotion: () => true, useEvent: () => () => undefined,
  withTiming: same, withRepeat: same, withDecay: () => 0, cancelAnimation() {}, runOnJS: same, setGestureState() {}, Easing: { quad: same, inOut: same },
};
