/** Brand tokens. `tokens.css` holds the same values for the web, and a test keeps the two in step. */
export const brand = { violet: "#8B5CF6", deepViolet: "#6D28D9", lavender: "#EDE9FE", turmeric: "#E8A317", success: "#16A34A", error: "#DC2626" };

export const light = {
  bg: "#FAF9FC", surface: "#FFFFFF", sunken: "#F2F0F7", line: "#E6E1F0", text: "#171717", muted: "#666070",
  primary: "#6D28D9", onPrimary: "#FFFFFF", tint: "#EDE9FE", onTint: "#5B21B6", success: "#15803D", error: "#C81E1E",
};
export type Palette = typeof light;
export const dark: Palette = {
  bg: "#11101A", surface: "#1A1826", sunken: "#0C0B13", line: "#2D2A3D", text: "#F4F2FA", muted: "#A8A2BA",
  primary: "#A78BFA", onPrimary: "#1B1030", tint: "#2A2145", onTint: "#D6C8FF", success: "#4ADE80", error: "#F87171",
};
export const radius = { control: 14, card: 24, bubble: 22 };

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
const PAIRS = [["#DDD6FE", "#4C1D95"], ["#FBE3B0", "#6B4300"], ["#FBD0DC", "#7F1D3F"], ["#CBE9DC", "#14532D"], ["#CFE3FA", "#1E3A6E"], ["#F5D5C0", "#6E2C0B"]] as const;
export function avatarColours(id: string): readonly [string, string] {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PAIRS[h % PAIRS.length]!;
}

/**
 * April's mark: a kolam. One unbroken line looped around separate dots, in a 100 x 100 box.
 * Shared so web and Android draw exactly the same figure.
 */
export const kolam = {
  path: "M50 35L65 50C76 61 93 64 93 50C93 36 76 39 65 50L50 65C39 76 36 93 50 93C64 93 61 76 50 65L35 50C24 39 7 36 7 50C7 64 24 61 35 50L50 35C61 24 64 7 50 7C36 7 39 24 50 35Z",
  dots: [[50, 20], [80, 50], [50, 80], [20, 50], [50, 50]] as const,
};
