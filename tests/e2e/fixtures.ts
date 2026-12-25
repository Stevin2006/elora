import { readFileSync } from "node:fs";
import { test as base, expect, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from "@playwright/test";
const demo = JSON.parse(readFileSync(new URL("../../database/seeds/demo_accounts.json", import.meta.url), "utf8")) as { password: string; accounts: string[] };
export const API = process.env.E2E_API_URL ?? "http://localhost:8000";
/** Signs a fictional demo account in through the web app's own session endpoint. */
export async function signedIn(browser: Browser, who: string, options: BrowserContextOptions = {}): Promise<BrowserContext> {
  const ctx = await browser.newContext({ permissions: ["microphone", "camera"], ...options });
  const res = await ctx.request.post("/session/login", { data: { identifier: `${who}@example.com`, password: demo.password }, headers: { origin: process.env.E2E_BASE_URL ?? "http://localhost:3000" } });
  if (!res.ok()) throw new Error(`Couldn't sign ${who} in: ${res.status()} ${await res.text()}`);
  return ctx;
}
export const problems = (page: Page) => { const found: string[] = []; page.on("pageerror", (e) => found.push(`pageerror: ${e.message}`)); page.on("console", (m) => { if (m.type() === "error" && !/status of 4\d\d|favicon/.test(m.text())) found.push(m.text().slice(0, 400)); }); return found; };
export const settle = async (page: Page) => { await expect(page.locator("#main")).toBeVisible(); await expect(page.locator('[role="status"][aria-label^="Loading"], #main .skeleton')).toHaveCount(0); };
export const test = base;
export { expect };
