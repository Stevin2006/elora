import { readFileSync } from "node:fs";
import { expect, problems, settle, signedIn, test } from "../fixtures";
const wide = { viewport: { width: 1280, height: 800 } };
test("the sidebar opens every place, and each sub-section has its own address", async ({ browser }) => {
  test.setTimeout(90_000);
  const ctx = await signedIn(browser, "ananya", wide), page = await ctx.newPage(), errors = problems(page);
  await page.goto("/");
  const side = page.getByRole("navigation", { name: "Main" }), parts = page.getByRole("navigation", { name: "Sections" });
  const all: [string, string[]][] = [["Family networks", ["Invitations"]], ["Family tree", ["Members", "Discover relations"]], ["Explore", []], ["Calls", ["Missed", "Audio", "Video"]], ["April", ["Voice chat", "Memories", "Reminders"]], ["Heritage", ["Record a story", "Timeline"]], ["Echo", ["Voice profiles", "Consent"]], ["Events", ["Calendar", "Past"]], ["Saved", []]];
  for (const [place, subs] of all) {
    const link = side.getByRole("link", { name: place, exact: true });
    await link.click(); await expect(link).toHaveAttribute("aria-current", "page");
    for (const s of subs) { const l = parts.getByRole("link", { name: s, exact: true }); await l.click(); await expect(l).toHaveAttribute("aria-current", "page"); await expect(link).toHaveAttribute("aria-current", "page"); }
    await settle(page);
  }
  await page.goto("/calls?view=missed"); await expect(parts.getByRole("link", { name: "Missed" })).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Control+k"); await expect(page).toHaveURL(/\/search$/);
  await expect(page.getByRole("searchbox")).toHaveCount(1); await expect(page.getByRole("banner").getByRole("link", { name: "Search" })).toHaveCount(0);
  expect(errors).toEqual([]); await ctx.close();
});
test("Rehearse and Reconnect stay out of the menu, and a phone keeps its five tabs instead of the sidebar", async ({ browser }) => {
  const ctx = await signedIn(browser, "ananya", wide), page = await ctx.newPage();
  await page.goto("/");
  const side = page.getByRole("navigation", { name: "Main" });
  await expect(side.getByRole("link", { name: "April", exact: true })).toBeVisible(); for (const n of ["Simulations", "Rehearse", "Reconnect"]) await expect(side.getByRole("link", { name: n })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(side.getByRole("link")).toHaveText(["Home", "Roots", "April", /Chats/, /Profile$/]);
  await side.getByRole("link", { name: "Profile" }).click();
  for (const n of ["Explore", "Saved", "Echo", "Settings"]) await expect(page.getByRole("navigation", { name: "Your things" }).getByRole("link", { name: n })).toBeVisible();
  await ctx.close();
});
test("a reminder, a saved story and chat filters work", async ({ browser }) => {
  const ctx = await signedIn(browser, "ananya", wide), page = await ctx.newPage(), what = `Ring about the lamp ${Date.now()}`;
  await page.goto("/april/reminders"); await page.getByRole("button", { name: "Add reminder" }).click();
  await page.getByLabel("What should April remind you about?").fill(what); await page.getByLabel("Date").fill("2031-01-05"); await page.getByRole("button", { name: "Set reminder" }).click();
  await expect(page.getByText(what)).toBeVisible(); await page.getByRole("button", { name: `Remove "${what}"` }).click(); await expect(page.getByText(what)).toBeHidden();
  await page.goto("/heritage"); await page.getByRole("link", { name: /Why we light one extra lamp/ }).click();
  await page.getByRole("button", { name: "Story options" }).click(); await Promise.all([page.waitForResponse((r) => r.url().includes("/saved?") && r.ok()), page.getByRole("menuitem", { name: "Save story" }).click()]);
  await page.goto("/saved"); await page.getByText("Stories", { exact: true }).click(); await page.getByRole("link", { name: /extra lamp/ }).click();
  await page.getByRole("button", { name: "Story options" }).click(); await Promise.all([page.waitForResponse((r) => r.url().includes("/saved?") && r.ok()), page.getByRole("menuitem", { name: "Remove from saved" }).click()]);
  await page.goto("/messages"); const list = page.getByRole("region", { name: "Messages" }); await expect(list.getByRole("listitem").first()).toBeVisible(); const all = await list.getByRole("listitem").count();
  await list.getByText("Families", { exact: true }).click(); await expect.poll(() => list.getByRole("listitem").count()).toBeLessThan(all);
  await ctx.close();
});
test("home suggests a call, filters posts and starts a post, a voice note or an event", async ({ browser }) => {
  const ctx = await signedIn(browser, "ananya", wide), page = await ctx.newPage();
  await page.goto("/");
  const april = page.getByRole("complementary").getByRole("region", { name: "April" });
  await expect(april.getByText(/It's a good time to call/)).toBeVisible();
  await april.getByRole("button", { name: /^Call / }).click(); await expect(page.getByRole("dialog", { name: /^Call / })).toBeVisible(); await page.keyboard.press("Escape");
  const filtered = page.waitForResponse((r) => r.url().includes("/feed?") && r.url().includes("kind=announcements"));
  await page.getByText("Announcements", { exact: true }).click(); expect((await filtered).ok()).toBe(true);
  await page.getByRole("button", { name: "Voice", exact: true }).click(); await expect(page.getByRole("dialog", { name: "Share something" }).getByRole("button", { name: /record/i })).toBeVisible(); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Event", exact: true }).click(); await expect(page.getByRole("dialog", { name: "Add an event" })).toBeVisible();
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
