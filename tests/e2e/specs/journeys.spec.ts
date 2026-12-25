import type { Page } from "@playwright/test";
import { expect, problems, settle, signedIn, test } from "../fixtures";
const view = { viewport: { width: 1280, height: 860 } };
const audioPlays = (p: Page) => expect.poll(() => p.evaluate(() => {
  const el = document.querySelector<HTMLAudioElement>("audio[data-elora-call]");
  return !!el && el.currentTime > 0.5 && !el.paused;
}), { timeout: 20_000 }).toBe(true);

test("demo: tree, cousin in another family, April with sources, story", async ({ browser }) => {
  const ctx = await signedIn(browser, "ananya", view), page = await ctx.newPage(), errors = problems(page);
  await page.goto("/tree"); await settle(page);
  await expect(page.locator(".react-flow__node").first()).toBeVisible();
  expect(await page.locator(".react-flow__node").count()).toBeGreaterThan(8);
  // Anjali belongs to a family Ananya isn't in. She can be found, with how they're related, but not contacted.
  await page.goto("/search"); await page.getByRole("searchbox").fill("Anjali");
  await page.getByRole("link", { name: /Anjali Sharma/ }).first().click();
  await expect(page.getByRole("heading", { name: "Anjali Sharma" })).toBeVisible();
  await expect(page.getByText(/cousin/i).first()).toBeVisible();
  await expect(page.locator("#main").getByRole("button", { name: "Message", exact: true })).toHaveCount(0);

  await page.goto("/april"); await page.getByRole("button", { name: "What happened in the family this week?" }).click();
  const reply = page.getByRole("article", { name: "April's reply" });
  await expect(reply).toBeVisible({ timeout: 20_000 });
  await reply.getByText(/\d+ sources?/).last().click();
  await reply.locator("details a").first().click();
  await expect(page).not.toHaveURL(/\/april/); await settle(page);

  await page.goto("/heritage"); await page.getByRole("link", { name: /Why we light one extra lamp/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /extra lamp/ })).toBeVisible();
  await page.goto("/rehearse"); await settle(page);
  await page.goto("/reconnect"); await expect(page.getByText(/won't take sides/)).toBeVisible();
  expect(errors).toEqual([]); await ctx.close();
});

test("a call with briefing, sound both ways and recording only after both agree", async ({ browser }) => {
  test.setTimeout(100_000);
  const a = await signedIn(browser, "ananya", view), b = await signedIn(browser, "kamala", view);
  const caller = await a.newPage(), callee = await b.newPage();
  await Promise.all([caller.goto("/messages"), callee.goto("/")]);
  await settle(callee);
  await caller.getByRole("link", { name: /Kamala Raghavan/ }).first().click();
  await caller.getByRole("button", { name: "Call", exact: true }).click();
  const brief = caller.getByRole("region", { name: "Before you call" });
  await expect(brief.getByRole("listitem").first()).toBeVisible();
  await caller.getByRole("button", { name: "Voice call" }).click();
  await callee.getByRole("alertdialog", { name: /Ananya.*calling/ }).getByRole("button").nth(1).click();
  await Promise.all([audioPlays(caller), audioPlays(callee)]);

  await caller.getByRole("button", { name: "Record", exact: true }).click();
  await caller.getByRole("button", { name: "Ask everyone" }).click();
  const agree = async (p: Page) => { const d = p.getByRole("dialog", { name: /What do you agree to|would like to record/ }); await d.getByRole("switch").nth(0).click(); await d.getByRole("switch").nth(1).click(); await d.getByRole("button", { name: /Agree to/ }).click(); };
  await agree(caller);
  await expect(caller.getByText("Waiting for everyone to agree")).toBeVisible();
  await expect(caller.getByText("Recording", { exact: true })).toHaveCount(0);
  await agree(callee);
  await Promise.all([caller, callee].map((p) => expect(p.getByText("Recording", { exact: true })).toBeVisible()));
  await caller.waitForTimeout(4000);
  const uploads = Promise.all([caller, callee].map((p) => p.waitForResponse((r) => /\/calls\/[^/]+\/tracks$/.test(r.url()) && r.request().method() === "POST", { timeout: 20_000 })));
  await caller.getByRole("button", { name: "End", exact: true }).click();
  for (const r of await uploads) expect(r.status()).toBeLessThan(300);
  await expect(callee.getByRole("dialog", { name: /Call with/ })).toHaveCount(0);
  await a.close(); await b.close();
});

test("messages arrive live, and survive a lost connection", async ({ browser }) => {
  const a = await signedIn(browser, "suresh", view), b = await signedIn(browser, "ananya", view);
  const p = await a.newPage(), q = await b.newPage(), text = `Platform 4, coach S7 (${Date.now()})`;
  await Promise.all([p.goto("/messages"), q.goto("/messages")]);
  await p.getByRole("link", { name: /Ananya Suresh/ }).first().click(); await q.getByRole("link", { name: /Suresh Raghavan/ }).first().click();
  await p.locator("#main form textarea").fill(text); await p.getByRole("button", { name: "Send", exact: true }).click();
  await expect(q.getByRole("log").getByText(text)).toBeVisible();
  await expect(p.getByRole("log").getByLabel("Read").last()).toBeVisible();
  await a.setOffline(true);
  await p.locator("#main form textarea").fill(`${text} again`); await p.getByRole("button", { name: "Send", exact: true }).click();
  await expect(p.getByRole("log").getByText(`${text} again`)).toBeVisible();
  await a.setOffline(false);
  await expect(q.getByRole("log").getByText(`${text} again`)).toHaveCount(1, { timeout: 30_000 });
  await a.close(); await b.close();
});

test("a post reaches only the people chosen", async ({ browser }) => {
  const a = await signedIn(browser, "arjun", view), b = await signedIn(browser, "suresh", view);
  const p = await a.newPage(), q = await b.newPage(), text = `Draft guest list ${Date.now()}`;
  await p.goto("/"); await p.getByRole("button", { name: /Share something/ }).first().click();
  const d = p.getByRole("dialog", { name: "Share something" });
  await d.getByRole("textbox").first().fill(text); await d.getByRole("button", { name: "Only me" }).click(); await d.getByRole("button", { name: "Share", exact: true }).click();
  await expect(p.locator("#main").getByText(text)).toBeVisible();
  await q.goto("/"); await settle(q); await expect(q.getByText(text)).toHaveCount(0);
  await q.goto("/search"); await q.getByRole("searchbox").fill(text); await q.waitForTimeout(1500); await expect(q.getByRole("link", { name: new RegExp(text) })).toHaveCount(0);
  await a.close(); await b.close();
});

test("someone new creates a family, adds a parent and invites them into that place", async ({ browser }) => {
  test.setTimeout(90_000);
  const stamp = Date.now(), pass = `e2e-${stamp}-words`;
  const join = async (name: string, link?: string) => {
    const ctx = await browser.newContext(view), p = await ctx.newPage();
    if (link) { await p.goto(link); await p.getByRole("link", { name: "Create your account" }).click(); } else await p.goto("/signup");
    await p.getByLabel("Your name").fill(name); await p.getByLabel("Email or phone").fill(`${name.split(" ")[0]!.toLowerCase()}.${stamp}@example.com`);
    if (link) await p.getByLabel("Language for April and chats").selectOption("te-IN");
    await p.getByLabel("Date of birth").fill(link ? "1962-04-02" : "1990-06-11"); await p.getByLabel("Password").fill(pass); await p.getByRole("button", { name: "Continue" }).click();
    await p.getByLabel("Six-digit code").fill((await p.getByRole("status").or(p.locator("strong.tabular-nums")).filter({ hasText: /\d{6}/ }).first().innerText()).match(/\d{6}/)![0]);
    await p.getByRole("button", { name: "Create account" }).click(); await p.getByRole("button", { name: "Continue" }).click();
    await expect(p.getByRole("heading", { name: "Your languages" })).toBeVisible(); await expect(p.getByLabel("Language for April and chats")).toHaveValue(link ? "te-IN" : "en-IN"); await p.getByRole("button", { name: "Continue" }).click();
    return { ctx, p };
  };
  const { ctx, p } = await join("Meera Pillai");
  await p.getByLabel("Family name").fill("Test Pillai family"); await p.getByRole("button", { name: "Create family" }).click();
  await expect(p.getByRole("heading", { name: "Test Pillai family" })).toBeVisible();
  await p.getByRole("button", { name: /Add (a )?relative/ }).first().click();
  const d = p.getByRole("dialog", { name: "Add a relative" });
  await d.getByLabel("Name", { exact: true }).fill("Leela Pillai"); await d.getByLabel("Gender").selectOption("FEMALE"); await d.getByRole("button", { name: /^Add my parent/ }).click();
  const row = p.getByRole("listitem").filter({ hasText: "Leela Pillai" }); await expect(row).toContainText("Your mother");
  await row.getByRole("button", { name: "Invite" }).click(); await p.getByRole("button", { name: "Create link" }).click();
  const mum = await join("Leela Pillai", await p.getByLabel("Invitation link").inputValue());
  await expect(mum.p.getByText(/already in the tree as/)).toBeVisible(); await mum.p.getByRole("button", { name: "Join family" }).click();
  await expect(mum.p.getByRole("group", { name: /Meera Pillai, daughter|Meera Pillai, child/ }).or(mum.p.getByText("Meera Pillai").first()).first()).toBeVisible();
  await ctx.close(); await mum.ctx.close();
});
