// Photographs the running app for the README, with the invented demo family. Needs a Sarvam key on the server for April's
// answers, and makes about five paid calls. Usage: E2E_CHANNEL=chrome node tests/e2e/screenshots.mjs [folder] [name,name]
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
const base = process.env.E2E_BASE_URL ?? "http://localhost:3000", out = process.argv[2] ?? new URL("../../docs/screenshots", import.meta.url).pathname.replaceAll("%20", " ");
const { password } = JSON.parse(readFileSync(new URL("../../database/seeds/demo_accounts.json", import.meta.url), "utf8"));
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || undefined, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const open = async (who, phone, dark) => {
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 860 }, deviceScaleFactor: phone ? 2 : 1.5, colorScheme: dark ? "dark" : "light", isMobile: phone, hasTouch: phone, permissions: ["microphone", "camera"] });
  const r = await ctx.request.post(`${base}/session/login`, { data: { identifier: `${who}@example.com`, password }, headers: { origin: base } });
  if (!r.ok()) throw new Error(`sign in ${who}: ${r.status()}`);
  return ctx;
};
const only = process.argv[3]?.split(",");
const shot = async (ctx, path, name, act) => {
  if (only && !only.includes(name)) return;
  const p = await ctx.newPage(); await p.goto(base + path); await p.locator("h1").first().waitFor(); await p.waitForFunction(() => !document.querySelector(".skeleton")).catch(() => {}); await p.waitForTimeout(1500);
  try { if (act) await act(p); await p.waitForTimeout(700); } catch (e) { console.log(name, String(e).split("\n")[0]); }
  await p.screenshot({ path: `${out}/${name}.png` }); await p.close();
};
const ask = (q) => async (p) => { await p.getByLabel("Ask April").last().fill(q); await p.keyboard.press("Enter"); await p.getByText(/\d+ sources?|Listen/).last().waitFor({ timeout: 45_000 }); };
const chat = (name, then) => async (p) => { await p.getByRole("link", { name }).first().click(); await p.waitForTimeout(2500); if (then) await then(p); };
const [a, ap, ta, dark] = await Promise.all([open("ananya"), open("ananya", true), open("latha", true), open("ananya", true, true)]);
const jobs = [
  () => shot(a, "/", "home"), () => shot(a, "/tree", "tree"), () => shot(a, "/heritage", "stories"), () => shot(a, "/events?view=calendar", "calendar"),
  () => shot(a, "/april", "april", ask("What did Paatti say about her knee?")), () => shot(a, "/messages", "checkin", chat(/Suresh Raghavan/)),
  () => shot(a, "/messages", "before-call", chat(/Kamala Raghavan/, async (p) => { await p.getByRole("button", { name: "Call", exact: true }).click(); await p.waitForTimeout(1800); })),
  () => shot(a, "/messages", "rehearsal", chat(/Suresh Raghavan/, async (p) => {
    await p.getByRole("link", { name: "Rehearse" }).click(); await p.getByLabel("What do you want to talk about?").fill("I'm leaving my job to start something of my own");
    await p.getByRole("button", { name: "Start rehearsing" }).click(); const say = p.getByPlaceholder("What would you say?"); await say.fill("Appa, I wanted you to hear this from me first.");
    await p.locator("form", { has: say }).getByRole("button").last().click(); await p.waitForTimeout(12_000);
  })),
  () => shot(ta, "/", "phone-tamil"), () => shot(ap, "/", "phone-home"), () => shot(ap, "/tree", "phone-tree"), () => shot(dark, "/messages", "phone-chat-dark", chat(/Kamala Raghavan/)),
  () => shot(ap, "/april", "phone-april-tamil", ask("பாட்டி எழுதிய வத்தக் குழம்பு எப்படி செய்வது?")),
];
// A few at a time, so that every page has settled before it's photographed.
await Promise.all([0, 1, 2].map(async () => { for (let j; (j = jobs.shift());) await j(); }));
await browser.close();
