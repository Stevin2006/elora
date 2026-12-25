/** Brand tokens. `tokens.css` holds the same values for the web, and a test keeps the two in step. */
/** One vivid purple on black, white and plain grey, with turmeric for small marks. `deep` and `night` stay the same in both themes. */
export const brand = { violet: "#7C3AED", turmeric: "#DFA013", deep: "#21104A", night: "#0A090C", hangUp: "#D92D20", answer: "#1E7B4A" };

/** `primary` colours text and lines; `fill` goes behind white text on buttons and your own messages. */
export const light = {
  bg: "#F8F5FD", surface: "#FFFFFF", sunken: "#F0ECF8", line: "#E4DEF0", text: "#1C1033", muted: "#5F5D66",
  primary: "#6D28D9", fill: "#7C3AED", onPrimary: "#FFFFFF", tint: "#EAE3FC", onTint: "#4C1D95", success: "#6D28D9", error: "#C2262E",
};
export type Palette = typeof light;
export const dark: Palette = {
  bg: "#000000", surface: "#100F13", sunken: "#1E1D21", line: "#2B2931", text: "#FFFFFF", muted: "#A5A3AC",
  primary: "#A78BFA", fill: "#7C3AED", onPrimary: "#FFFFFF", tint: "#25174A", onTint: "#D9CCFF", success: "#A78BFA", error: "#FF8A8A",
};
export const radius = { control: 12, card: 18, bubble: 18 };

/** WCAG contrast ratio of two hex colours. */
export function contrast(a: string, b: string): number {
  const lum = (h: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(h.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

/** A stable, readable avatar colour pair for someone without a photo. */
const PAIRS = [["#F3CFDD", "#74183F"], ["#F3DDA6", "#5E3F00"], ["#DCD2FA", "#45208F"], ["#F2D0BF", "#6E2C0B"], ["#CBDDE3", "#1D4350"], ["#DCDCE2", "#3B3A45"]] as const;
export function avatarColours(id: string): readonly [string, string] {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PAIRS[h % PAIRS.length]!;
}

/** Elora's mark, two relatives inside a heart, and April's sparkle. Both in a 100 x 100 box, shared by web and Android. */
export const heart = {
  outline: "M50 95C44 93 6 70 4 37C3 18 16 6 30 6C39 6 46 10 50 17C54 10 61 6 70 6C84 6 97 18 96 37C94 70 56 93 50 95Z",
  heads: [[33, 32, 9.5], [68, 31, 7.5]] as const,
  bodies: ["M21 48C25 42 34 42 39 47C43 51 47 55 47 60L49 78C40 73 27 64 21 48Z", "M79 45C75 40 67 41 62 46C57 50 53 54 52 60L51 78C62 72 75 62 79 45Z"] as const,
};
export const sparkle = "M50 9C54 32 68 46 91 50C68 54 54 68 50 91C46 68 32 54 9 50C32 46 46 32 50 9Z";
