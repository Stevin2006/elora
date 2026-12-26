import type { Page } from "@playwright/test";
// Venkat, Latha, Kamala, Raghavan and Ammini read Elora in Tamil or Malayalam, so shared words are matched in either form.
import { expect, problems, settle, signedIn, test } from "../fixtures";
const view = { viewport: { width: 1280, height: 860 } };
const openChat = async (p: Page, name: RegExp) => { await p.goto("/messages"); await p.getByRole("region", { name: /Messages|Chats|செய்திகள்|അരട്ട|സന്ദേശങ്ങൾ/ }).getByRole("link", { name }).first().click(); await expect(p.locator("#main form textarea")).toBeVisible(); };

test("signing in lasts through a refresh, and signing out closes every page", async ({ browser }) => {
  const ctx = await signedIn(browser, "venkat", view), page = await ctx.newPage(), errors = problems(page);
  await page.goto("/profile"); await expect(page.getByRole("heading", { level: 1, name: "Venkat Raghavan" })).toBeVisible();
  await page.reload(); await expect(page.getByRole("heading", { level: 1, name: "Venkat Raghavan" })).toBeVisible();
  await page.getByRole("button", { name: /Sign out|வெளியேறு/ }).click(); await expect(page).toHaveURL(/\/(welcome|signin)/);
  await page.goto("/messages"); await expect(page).toHaveURL(/\/(welcome|signin)/);
  expect(errors).toEqual([]); await ctx.close();
});

test("many tabs opened at once all stay signed in", async ({ browser }) => {
  const ctx = await signedIn(browser, "deepa", view);
  await ctx.addInitScript(() => Object.defineProperty(navigator, "locks", { value: undefined })); // as on a plain http address
  const pages = await Promise.all(Array.from({ length: 8 }, () => ctx.newPage()));
  await Promise.all(pages.map((p) => p.goto("/profile")));
  for (const p of pages) await expect(p.getByRole("heading", { level: 1, name: "Deepa Sharma" })).toBeVisible();
  await pages[0]!.reload(); await expect(pages[0]!.getByRole("heading", { level: 1, name: "Deepa Sharma" })).toBeVisible();
  await ctx.close();
});

test("a post gets a comment and a reaction, and its author is told", async ({ browser }) => {
  const a = await signedIn(browser, "latha", view), b = await signedIn(browser, "meenakshi", view), p = await a.newPage(), q = await b.newPage(), text = `Filter coffee at four ${Date.now()}`;
  await p.goto("/"); await p.getByRole("button", { name: /Share something|ஏதாவது/ }).first().click();
  const d = p.getByRole("dialog"); await d.getByRole("textbox").first().fill(text); await d.getByRole("button", { name: /^(Share|பகிர்)$/ }).click(); await expect(d).toHaveCount(0);
  await q.goto("/"); const post = q.getByRole("article").filter({ hasText: text }); await expect(post).toBeVisible();
  await post.getByRole("link", { name: /comment/i }).click(); await q.getByLabel("Write a comment").fill("Keeping mine hot"); await q.getByRole("button", { name: "Send comment" }).click();
  await expect(q.getByRole("region", { name: "Comments" }).getByText("Keeping mine hot")).toBeVisible();
  await p.goto("/notifications"); await expect(p.getByText(/Meenakshi/).first()).toBeVisible();
  await p.goto("/"); const mine = p.getByRole("article").filter({ hasText: text }); await expect(mine.getByRole("link", { name: "1 comments" }).or(mine.getByRole("link", { name: "1 comment" }))).toBeVisible();
  await a.close(); await b.close();
});

test("a family chat reaches several relatives at once", async ({ browser }) => {
  const who = ["venkat", "latha", "raghavan"], ctxs = await Promise.all(who.map((w) => signedIn(browser, w, view))), pages = await Promise.all(ctxs.map((c) => c.newPage())), text = `Who has the brass lamp? ${Date.now()}`;
  await Promise.all(pages.map((p) => openChat(p, /Iyer Family/)));
  await pages[0]!.locator("#main form textarea").fill(text); await pages[0]!.getByRole("button", { name: "Send", exact: true }).click();
  for (const p of pages) await expect(p.getByRole("log").getByText(text)).toHaveCount(1);
  await pages[1]!.reload(); await expect(pages[1]!.getByRole("log").getByText(text)).toHaveCount(1);
  await Promise.all(ctxs.map((c) => c.close()));
});

test("a video call can be refused, and answered with pictures both ways", async ({ browser }) => {
  test.setTimeout(80_000);
  const a = await signedIn(browser, "suresh", view), b = await signedIn(browser, "radha", view), p = await a.newPage(), q = await b.newPage();
  await Promise.all([openChat(p, /Radha Suresh/).catch(async () => { await p.goto("/tree"); }), q.goto("/")]); await settle(q);
  if (!p.url().includes("/messages/")) { await p.goto("/search"); await p.getByRole("searchbox").fill("Radha"); await p.getByRole("link", { name: /Radha Suresh/ }).first().click(); await p.locator("#main").getByRole("button", { name: /^(Message|செய்தி)$/ }).click(); await expect(p).toHaveURL(/\/messages\//); }
  const ring = async () => { await p.getByRole("button", { name: "Call", exact: true }).click(); await p.getByRole("button", { name: /Video call|வீடியோ அழைப்பு/ }).click(); };
  const ringing = q.getByRole("alertdialog", { name: /Suresh.*calling/ });
  await ring(); await ringing.getByRole("button", { name: "Decline" }).click();
  await expect(ringing).toHaveCount(0); await expect(p.getByRole("dialog", { name: /Call with/ })).toHaveCount(0, { timeout: 15_000 });
  await ring(); await ringing.getByRole("button", { name: "Answer" }).click();
  for (const x of [p, q]) await expect.poll(() => x.evaluate(() => [...document.querySelectorAll("video")].filter((v) => v.videoWidth > 0 && v.currentTime > 0.3).length), { timeout: 25_000 }).toBeGreaterThan(1);
  await q.getByRole("button", { name: "End", exact: true }).click(); await expect(p.getByRole("dialog", { name: /Call with/ })).toHaveCount(0, { timeout: 15_000 });
  await a.close(); await b.close();
});

test("a story written by one relative is read by another", async ({ browser }) => {
  const a = await signedIn(browser, "meenakshi", view), b = await signedIn(browser, "karthik", view), p = await a.newPage(), q = await b.newPage(), title = `The well that sang ${Date.now()}`;
  await p.goto("/heritage/new"); await p.getByRole("radio", { name: /^(Write|எழுது)$/ }).click(); await p.getByLabel("The story").fill("Every monsoon the old well hummed one note, and Amma said it was keeping time."); await p.getByLabel("Title").fill(title);
  await p.getByRole("button", { name: /Save story|கதையைச் சேமி/ }).click(); await expect(p.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await q.goto("/heritage"); await q.getByRole("link", { name: new RegExp(title) }).click(); await expect(q.getByRole("heading", { level: 1, name: title })).toBeVisible(); await expect(q.getByText(/keeping time/)).toBeVisible();
  await a.close(); await b.close();
});

test("a story can be added from photos of its pages", async ({ browser }) => {
  const a = await signedIn(browser, "meenakshi", view), p = await a.newPage(), title = `Recipe card ${Date.now()}`;
  await p.goto("/heritage/new"); await p.getByRole("radio", { name: /^(From paper|காகிதத்திலிருந்து)$/ }).click();
  const save = p.getByRole("button", { name: /Save story|கதையைச் சேமி/ }); await p.getByLabel("Title").fill(title); await expect(save).toBeDisabled();
  await p.getByLabel(/Choose photos of the pages|பக்கங்களின் படங்களைத் தேர்ந்தெடு/).setInputFiles({ name: "page.png", mimeType: "image/png", buffer: await p.screenshot() });
  await save.click(); await expect(p.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(p.getByText(/typing out the pages|photos are safe|Typed out by a computer/)).toBeVisible();
  await a.close();
});

test("April can be shut out of a chat and stays out after a refresh", async ({ browser }) => {
  const a = await signedIn(browser, "ananya", view), p = await a.newPage();
  await openChat(p, /Kamala Raghavan/); await p.getByRole("button", { name: "Chat details" }).click();
  const april = p.getByRole("dialog").getByRole("switch", { name: /Let April use my messages here/ }), was = await april.getAttribute("aria-checked");
  await april.click(); await expect(april).not.toHaveAttribute("aria-checked", was!); await p.reload(); await p.getByRole("button", { name: "Chat details" }).click();
  await expect(april).not.toHaveAttribute("aria-checked", was!); await april.click(); await expect(april).toHaveAttribute("aria-checked", was!); await p.keyboard.press("Escape");
  await p.goto("/calls"); await expect(p.getByRole("link", { name: /Kamala Raghavan/ }).first()).toBeVisible();
  await a.close();
});
