// Draws the Android app's icons and the web icon from Elora's heart. Run: node tests/e2e/render-icons.mjs
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
const root = new URL("../../", import.meta.url), src = readFileSync(new URL("packages/design-tokens/src/index.ts", root), "utf8");
const block = src.slice(src.indexOf("export const heart")), outline = /outline:\s*"([^"]+)"/.exec(block)[1], heads = JSON.parse(/heads:\s*(\[\[.*?\]\])/.exec(block)[1]), bodies = JSON.parse(/bodies:\s*(\[.*?\])/.exec(block)[1]);
const people = `${heads.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join("")}${bodies.map((d) => `<path d="${d}"/>`).join("")}`;
/** The two people are cut out, so whatever is behind shows through. */
const mark = (size, colour) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100"><mask id="m"><path d="${outline}" fill="#fff"/><g fill="#000">${people}</g></mask><rect width="100" height="100" fill="${colour}" mask="url(#m)"/></svg>`;
writeFileSync(new URL("apps/web/app/icon.svg", root), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${outline}" fill="#C2185B"/><g fill="#fff">${people}</g></svg>\n`);
const jobs = [["icon", 1024, 660, "#fff", "#C2185B"], ["adaptive", 1024, 520, "#fff", null], ["splash", 720, 600, "#C2185B", null], ["notification", 96, 90, "#fff", null]];
const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || undefined });
for (const [name, size, inner, colour, bg] of jobs) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<body style="margin:0;width:${size}px;height:${size}px;display:grid;place-items:center;background:${bg ?? "transparent"}">${mark(inner, colour)}</body>`);
  await page.screenshot({ path: new URL(`apps/mobile/assets/${name}.png`, root).pathname.replaceAll("%20", " "), omitBackground: !bg });
  await page.close();
}
await browser.close();
