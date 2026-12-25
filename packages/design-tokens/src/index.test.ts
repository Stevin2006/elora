import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { avatarColours, contrast, dark, light } from "./index";

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");
const [lightCss, darkCss] = css.split('[data-theme="dark"]') as [string, string];

test.each([["light", light, lightCss], ["dark", dark, darkCss]] as const)("%s CSS matches the shared tokens", (_n, t, text) => {
  for (const [k, v] of Object.entries(t))
    expect(text).toContain(`--${k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}: ${v};`);
});

test.each([["light", light], ["dark", dark]] as const)("%s text pairs meet WCAG AA", (_n, t) => {
  for (const [fg, bg] of [["text", "bg"], ["text", "surface"], ["muted", "bg"], ["muted", "surface"], ["muted", "sunken"],
    ["onPrimary", "primary"], ["onTint", "tint"], ["primary", "surface"], ["success", "surface"], ["error", "surface"], ["error", "bg"]] as const)
    expect(contrast(t[fg], t[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
});

test("avatar colours are stable and readable", () => {
  for (let i = 0; i < 60; i++) {
    const [bg, fg] = avatarColours(`person-${i}`);
    expect(avatarColours(`person-${i}`)).toEqual([bg, fg]);
    expect(contrast(bg, fg)).toBeGreaterThan(4.5);
  }
});
