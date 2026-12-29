import { readFileSync } from "node:fs";
import { expect, problems, settle, signedIn, test } from "../fixtures";
const wide = { viewport: { width: 1280, height: 800 } };
test("the rail opens every place, and each section and view has its own address", async ({ browser }) => {
  test.setTimeout(90_000);
  const ctx = await signedIn(browser, "ananya", wide), page = await ctx.newPage(), errors = problems(page);
  await page.goto("/");
  const rail = page.getByRole("navigation", { name: "Main" }), parts = page.getByRole("navigation", { name: "Sections" }), views = page.getByRole("navigation", { name: "Show" });
  const all: [RegExp, string[]][] = [[/^April$/, ["Remembered", "Reminders"]], [/^Family$/, ["People", "Calendar", "Families", "Invitations", "Find a relation"]], [/^Memories$/, ["Timeline", "Echo", "Saved"]], [/^Chats/, []], [/^Home$/, []]];
  for (const [place, subs] of all) {
    const link = rail.getByRole("link", { name: place });
    await link.click(); await expect(link).toHaveAttribute("aria-current", "page");
    for (const s of subs) { const l = parts.getByRole("link", { name: s, exact: true }); await l.click(); await expect(l).toHaveAttribute("aria-current", "page"); await expect(link).toHaveAttribute("aria-current", "page"); }
    await settle(page);
  }
  for (const [path, names] of [["/calls", ["Missed", "Audio", "Video"]], ["/events", ["Month", "Past"]], ["/echo", ["Who may use my voice", "Permissions"]]] as const) {
    await page.goto(path);
    for (const n of names) { const l = views.getByRole("link", { name: n, exact: true }); await l.click(); await expect(l).toHaveAttribute("aria-current", "page"); }
  }
  await page.goto("/calls?view=missed"); await expect(views.getByRole("link", { name: "Missed" })).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Control+k"); await expect(page).toHaveURL(/\/search$/); await expect(page.getByRole("searchbox")).toHaveCount(1);
  expect(errors).toEqual([]); await ctx.close();
});
test("Rehearse and Reconnect stay out of the menu, and a phone has the same five places at the bottom", async ({ browser }) => {
  const ctx = await signedIn(browser, "ananya", wide), page = await ctx.newPage();
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "April", exact: true })).toBeVisible(); for (const n of ["Simulations", "Rehearse", "Reconnect"]) await expect(nav.getByRole("link", { name: n })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(nav.getByRole("link")).toHaveText(["Home", /Chats/, "April", "Family", "Memories"]);
  const top = page.getByRole("banner"); for (const n of [/Search/, /Alerts|Notifications/]) await expect(top.getByRole("link", { name: n })).toBeVisible();
  await page.goto("/profile"); for (const n of ["Settings", "Privacy"]) await expect(page.getByRole("navigation", { name: "Your things" }).getByRole("link", { name: n })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await ctx.close();
});
test("a reminder, a saved story and chat filters work", async ({ browser }) => {
  const ctx = await signedIn(browser, "ananya", wide), page = await ctx.newPage(), what = `Ring about the lamp ${Date.now()}`;
  await page.goto("/april/reminders"); await page.getByRole("button", { name: "Add reminder" }).click();
  await page.getByLabel("What should April remind you about?").fill(what); await page.getByLabel("Date").fill("2031-01-05"); await page.getByRole("button", { name: "Set reminder" }).click();
  await page.getByRole("button", { name: `Change "${what}"` }).click(); await expect(page.getByLabel("Date")).toHaveValue("2031-01-05"); await page.getByLabel("Date").fill("2031-01-07"); await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("listitem").filter({ hasText: what })).toContainText(/7 Jan/);
  await expect(page.getByText(what)).toBeVisible(); await page.getByRole("button", { name: `Remove "${what}"` }).click(); await expect(page.getByText(what)).toBeHidden();
  await page.goto("/heritage"); await page.getByRole("link", { name: /Why we light one extra lamp/ }).click();
  // An interrupted run can leave the story saved; put that right first.
  const saved = async (item: string) => { await page.getByRole("button", { name: "Story options" }).click(); await Promise.all([page.waitForResponse((r) => r.url().includes("/saved?") && r.ok()), page.getByRole("menuitem", { name: item }).click()]); };
  await page.getByRole("button", { name: "Story options" }).click(); const left = await page.getByRole("menuitem", { name: "Remove from saved" }).count(); await page.keyboard.press("Escape");
  if (left) await saved("Remove from saved");
  await saved("Save story");
  await page.goto("/saved"); await page.getByRole("radio", { name: "Stories" }).click(); await page.getByRole("link", { name: /extra lamp/ }).click();
  await page.getByRole("button", { name: "Story options" }).click(); await Promise.all([page.waitForResponse((r) => r.url().includes("/saved?") && r.ok()), page.getByRole("menuitem", { name: "Remove from saved" }).click()]);
  await page.goto("/messages"); const list = page.getByRole("region", { name: /Messages|Chats/ }); await expect(list.getByRole("listitem").first()).toBeVisible(); const all = await list.getByRole("listitem").count();
  await list.getByText("Families", { exact: true }).click(); await expect.poll(() => list.getByRole("listitem").count()).toBeLessThan(all);
  await ctx.close();
});
test("the garland suggests a call, and home asks April, filters posts and starts a voice note or an event", async ({ browser }) => {
  const ctx = await signedIn(browser, "ananya", wide), page = await ctx.newPage();
  await page.goto("/");
  const circle = page.getByRole("region", { name: "Your family circle" }), kamala = circle.getByRole("button", { name: /^Kamala Raghavan/ });
  await kamala.click(); await expect(kamala).toHaveAttribute("aria-pressed", "true");
  await circle.getByRole("button", { name: "Call Kamala" }).click(); await expect(page.getByRole("dialog", { name: /^Call / })).toBeVisible(); await page.keyboard.press("Escape");
  const filtered = page.waitForResponse((r) => r.url().includes("/feed?") && r.url().includes("kind=announcements"));
  await page.getByText("Announcements", { exact: true }).click(); expect((await filtered).ok()).toBe(true);
  await page.getByRole("button", { name: "Voice", exact: true }).click(); await expect(page.getByRole("dialog", { name: "Share something" }).getByRole("button", { name: /record/i })).toBeVisible(); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Event", exact: true }).click(); await expect(page.getByRole("dialog", { name: "Add an event" })).toBeVisible(); await page.keyboard.press("Escape");
  await page.getByRole("form", { name: "Ask April" }).getByRole("textbox").fill("Whose birthday is coming up?"); await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/april$/); await expect(page.getByRole("article", { name: "April's reply" })).toBeVisible({ timeout: 20_000 });
  await ctx.close();
});
test("a one-to-one chat opens its own rehearsal, and April's check-ins can be switched on there", async ({ browser }) => {
  const ctx = await signedIn(browser, "suresh", wide), page = await ctx.newPage(), errors = problems(page);
  await page.goto("/messages"); await page.getByRole("link", { name: /Ananya Suresh/ }).first().click();
  await page.getByRole("link", { name: "Rehearse" }).click(); await expect(page.getByRole("heading", { name: "Rehearse for Ananya" })).toBeVisible();
  await expect(page.getByText("Nothing is sent to Ananya")).toBeVisible(); await expect(page.getByLabel("What do you want to talk about?")).toBeVisible(); await expect(page.getByLabel("Who is it with?")).toHaveCount(0);
  await page.getByRole("link", { name: "Back to the chat" }).click(); await page.getByRole("button", { name: "Chat details" }).click();
  const on = page.getByRole("dialog").getByRole("switch", { name: /Check in with me/ }), was = await on.getAttribute("aria-checked");
  await on.click(); await expect(on).not.toHaveAttribute("aria-checked", was!); await on.click(); await expect(on).toHaveAttribute("aria-checked", was!);
  await page.keyboard.press("Escape"); await page.goto("/messages"); await page.getByRole("link", { name: /Iyer Family/ }).first().click();
  await expect(page.getByRole("button", { name: "Chat details" })).toBeEnabled(); await expect(page.getByRole("link", { name: "Rehearse" })).toHaveCount(0);
  expect(errors).toEqual([]); await ctx.close();
});
test("the family calendar downloads as a file other calendars open", async ({ browser }) => {
  const ctx = await signedIn(browser, "arjun", wide), page = await ctx.newPage();
  await page.goto("/events"); const file = page.waitForEvent("download"); await page.getByRole("button", { name: "Add to my calendar" }).click();
  const got = await file; expect(got.suggestedFilename()).toBe("elora.ics"); expect(readFileSync(await got.path(), "utf8")).toMatch(/^BEGIN:VCALENDAR[\s\S]*BEGIN:VEVENT[\s\S]*END:VCALENDAR/);
  await ctx.close();
});
