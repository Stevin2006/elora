import AxeBuilder from "@axe-core/playwright";
import type { APIRequestContext, Page } from "@playwright/test";
import { API, expect, problems, settle, signedIn, test } from "../fixtures";
const SHOTS = process.env.E2E_SHOTS;
const FIXED = ["/", "/tree", "/families", "/search", "/messages", "/calls", "/april", "/april/voice", "/memories", "/heritage", "/heritage/new", "/echo", "/echo/practice", "/reconnect", "/events", "/notifications", "/profile", "/settings", "/saved", "/tree/discover", "/april/reminders", ...["families?view=invitations", "tree?view=members", "echo/practice?view=text", "echo/practice?view=voice", "echo/practice?view=history", "reconnect?view=rehearsal", "reconnect?view=mediation", "heritage?view=timeline", "echo?view=profiles", "echo?view=consent", "events?view=calendar", "settings?view=privacy", "settings?view=security", "settings?view=consent", "settings?view=language", "settings?view=notifications"].map((p) => `/${p}`)];
async function details(page: Page): Promise<string[]> {
  const res = page.waitForResponse((r) => r.url().includes("/session/refresh") && r.ok());
  await page.goto("/"); const { access_token } = await (await res).json();
  const get = async (r: APIRequestContext, p: string) => (await r.get(`${API}/api/v1${p}`, { headers: { authorization: `Bearer ${access_token}` } })).json();
  const [fam, chats, stories, calls, feed, tree] = await Promise.all(["/families", "/conversations", "/stories", "/calls", "/feed", "/relationships/tree"].map((p) => get(page.request, p)));
  const other = tree.nodes.find((n: { user_id: string; id: string }) => n.user_id && n.id !== tree.root_person_id);
  return [`/families/${fam[0].id}`, `/messages/${chats[0].id}`, `/heritage/${stories[0].id}`, `/posts/${feed.items[0].id}`, `/people/${other.id}`, `/tree?person=${other.id}`, ...calls.items.filter((c: { has_transcript: boolean }) => c.has_transcript).slice(0, 1).map((c: { id: string }) => `/calls/${c.id}`)];
}
const views = { desktop: { viewport: { width: 1366, height: 860 }, colorScheme: "light" }, phone: { viewport: { width: 390, height: 844 }, colorScheme: "dark", hasTouch: true, isMobile: true } } as const;
// Each part signs in as someone else, so the parts can run side by side and more kinds of family data get rendered.
const PARTS = [["desktop", "ananya", 0], ["desktop", "suresh", 1], ["desktop", "arjun", 2], ["phone", "radha", 0], ["phone", "kamala", 1], ["phone", "ammini", 2]] as const;
for (const [name, who, part] of PARTS) test(`screens open cleanly on ${name}, part ${part + 1} of 3`, async ({ browser }) => {
  test.setTimeout(120_000);
  const ctx = await signedIn(browser, who, views[name]), page = await ctx.newPage(), errors = problems(page), bad: string[] = [];
  const paths = part === 2 ? await details(page) : FIXED.filter((_, i) => i % 2 === part);
  for (const path of paths) {
    errors.length = 0;
    try { await page.goto(path); await settle(page); } catch (e) { bad.push(`${path}: never finished loading: ${String(e).split("\n")[0]}`); }
    await page.waitForTimeout(500);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (wide > 1) bad.push(`${path}: ${wide}px wider than the screen`);
    errors.forEach((e) => bad.push(`${path}: ${e}`));
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).exclude("nextjs-portal").analyze();
    axe.violations.forEach((v) => bad.push(`${path}: ${v.id} (${v.nodes.length}) ${v.nodes[0]!.target.join(" ")} ${v.nodes[0]!.failureSummary?.split("\n")[1] ?? ""}`));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}${path.replace(/\?person=.*/, "-open").replace("?view=", "-").replace(/[a-f0-9-]{36}/, "id").replaceAll("/", "_")}.png` });
  }
  await ctx.close();
  expect(bad).toEqual([]);
});
test("signed-out screens open cleanly", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await ctx.newPage(), bad: string[] = [], errors = problems(page);
  for (const path of ["/welcome", "/signin", "/signup", "/recover", "/join"]) {
    await page.goto(path); await expect(page.getByRole("heading", { level: 1 })).toBeVisible(); await page.waitForTimeout(700);
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).exclude("nextjs-portal").analyze();
    axe.violations.forEach((v) => bad.push(`${path}: ${v.id} ${v.nodes[0]!.target.join(" ")}`));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/out${path.replaceAll("/", "_")}.png` });
  }
  expect([...bad, ...errors]).toEqual([]);
  await page.goto("/messages"); await expect(page).toHaveURL(/\/welcome/); await ctx.close();
});
