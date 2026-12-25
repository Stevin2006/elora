// Draws the Android app's icons from the kolam mark. Run: node tests/e2e/render-icons.mjs
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
const root = new URL("../../", import.meta.url), src = readFileSync(new URL("packages/design-tokens/src/index.ts", root), "utf8");
const block = src.slice(src.indexOf("kolam")), path = /path:\s*"([^"]+)"/.exec(block)[1], dots = JSON.parse(/dots:\s*(\[\[[\s\S]*?\]\])/.exec(block)[1]);
const mark = (size, line, dot, weight = 5.5) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">${dots.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${weight * 0.75}" fill="${dot}"/>`).join("")}<path d="${path}" fill="none" stroke="${line}" stroke-width="${weight}" stroke-linecap="round"/></svg>`;
const jobs = [["icon", 1024, 640, "#fff", "#E8A317", "#2A1160"], ["adaptive", 1024, 540, "#fff", "#E8A317", null], ["splash", 720, 640, "#8B5CF6", "#E8A317", null], ["notification", 96, 88, "#fff", "#fff", null, 9]];
const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || undefined });
for (const [name, size, inner, line, dot, bg, weight] of jobs) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<body style="margin:0;width:${size}px;height:${size}px;display:grid;place-items:center;background:${bg ?? "transparent"}">${mark(inner, line, dot, weight)}</body>`);
  await page.screenshot({ path: new URL(`apps/mobile/assets/${name}.png`, root).pathname.replaceAll("%20", " "), omitBackground: !bg });
  await page.close();
}
await browser.close();
