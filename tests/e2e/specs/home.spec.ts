import { expect, problems, settle, signedIn, test } from "../fixtures";
const wide = { viewport: { width: 1280, height: 800 } };
test("the sidebar opens every place, and each sub-section has its own address", async ({ browser }) => {
  test.setTimeout(90_000);
  const ctx = await signedIn(browser, "ananya", wide), page = await ctx.newPage(), errors = problems(page);
  await page.goto("/");
  const side = page.getByRole("navigation", { name: "Main" }), parts = page.getByRole("navigation", { name: "Sections" });
  const all: [string, string[]][] = [["Family networks", ["Invitations"]], ["Family tree", ["Members", "Discover relations"]], ["Explore", []], ["Calls", ["Missed", "Audio", "Video"]], ["April", ["Voice chat", "Memories", "Reminders"]], ["Simulations", ["Text", "Voice", "History"]], ["Reconnect", ["Rehearsal", "Mediation"]], ["Heritage", ["Record a story", "Timeline"]], ["Echo", ["Voice profiles", "Consent"]], ["Events", ["Calendar", "Past"]], ["Saved", []]];
  for (const [place, subs] of all) {
    const link = side.getByRole("link", { name: place, exact: true });
    await link.click(); await expect(link).toHaveAttribute("aria-current", "page");
    for (const s of subs) { const l = parts.getByRole("link", { name: s, exact: true }); await l.click(); await expect(l).toHaveAttribute("aria-current", "page"); await expect(link).toHaveAttribute("aria-current", "page"); }
    await settle(page);
  }
  await page.goto("/calls?view=missed"); await expect(parts.getByRole("link", { name: "Missed" })).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Control+k"); await expect(page).toHaveURL(/\/search$/);
  expect(errors).toEqual([]); await ctx.close();
});
test("April's submenu folds, and a phone keeps its five tabs instead of the sidebar", async ({ browser }) => {
  const ctx = await signedIn(browser, "ananya", wide), page = await ctx.newPage();
  await page.goto("/");
  const side = page.getByRole("navigation", { name: "Main" });
  await side.getByRole("button", { name: "Hide Simulations and Reconnect" }).click(); await expect(side.getByRole("link", { name: "Reconnect" })).toBeHidden();
  await side.getByRole("button", { name: "Show Simulations and Reconnect" }).click(); await expect(side.getByRole("link", { name: "Reconnect" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(side.getByRole("link")).toHaveText(["Home", "Roots", "April", /Chats/, /Profile$/]);
  await side.getByRole("link", { name: "Profile" }).click();
  for (const n of ["Explore", "Simulations", "Reconnect", "Saved", "Echo", "Settings"]) await expect(page.getByRole("navigation", { name: "Your things" }).getByRole("link", { name: n })).toBeVisible();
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
