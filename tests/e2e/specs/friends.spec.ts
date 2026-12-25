import { expect, settle, signedIn, test } from "../fixtures";
// Farah and Joel are in no family. Joel starts out with one request to Ananya and no friends.
test("two people outside each other's families become friends, talk, and part", async ({ browser }) => {
  const [a, b] = await Promise.all([signedIn(browser, "joel"), signedIn(browser, "farah")]), joel = await a.newPage(), farah = await b.newPage();
  await joel.goto("/friends"); await settle(joel);
  const look = async (name: string) => { await joel.getByLabel("Their username").fill(name); await joel.getByRole("button", { name: "Find", exact: true }).click(); };
  await look("farah"); await expect(joel.getByText(/Nobody can be found as "farah"/)).toBeVisible(); // half a username finds nobody
  await look("@Farah.Siddiqui"); await joel.getByRole("link", { name: /Farah Siddiqui/ }).click();
  await expect(joel.getByText("@farah.siddiqui")).toBeVisible(); await expect(joel.getByRole("button", { name: "Message", exact: true })).toHaveCount(0);
  await farah.goto("/friends"); await settle(farah);
  await joel.getByRole("button", { name: "Add friend" }).click(); await expect(joel.getByRole("button", { name: "Cancel request" })).toBeVisible();
  const asked = farah.getByRole("region", { name: "Friend requests" }); await expect(asked.getByText("Joel D'Souza")).toBeVisible(); // arrives without a reload
  await asked.getByRole("button", { name: "Accept" }).click(); await expect(asked).toHaveCount(0);
  await expect(joel.getByText("Your friend", { exact: true })).toBeVisible();
  await joel.getByRole("button", { name: "Message", exact: true }).click(); await joel.waitForURL(/\/messages\/.+/);
  await joel.getByLabel("Write a message").fill("Ride on Sunday?"); await joel.keyboard.press("Enter"); await expect(joel.getByRole("log").getByText("Ride on Sunday?")).toBeVisible();
  await joel.getByRole("link", { name: "Rehearse" }).click(); await expect(joel.getByRole("heading", { name: "Rehearse for Farah" })).toBeVisible(); await settle(joel); if (process.env.E2E_SHOTS) await joel.screenshot({ path: `${process.env.E2E_SHOTS}/friend-rehearse.png` });
  await joel.getByRole("link", { name: "Back to the chat" }).click();
  await joel.getByRole("button", { name: "Call", exact: true }).click(); await expect(joel.getByRole("button", { name: "Voice call" })).toBeVisible();
  await expect(joel.getByText("Before you call")).toHaveCount(0); await expect(joel.getByRole("alertdialog")).toHaveCount(0); await joel.keyboard.press("Escape");
  await farah.getByRole("region", { name: "Your friends" }).getByRole("link", { name: /Joel/ }).click();
  await farah.getByRole("button", { name: "More" }).click(); await farah.getByRole("menuitem", { name: "Remove friend" }).click(); await expect(farah.getByRole("button", { name: "Add friend" })).toBeVisible();
  await joel.getByLabel("Write a message").fill("Hello again"); await joel.keyboard.press("Enter"); await expect(joel.getByText(/You can't message this person/).first()).toBeVisible();
  await a.close(); await b.close();
});
test("a cousin's page draws how we connect, and shows friends in common", async ({ browser }) => {
  const ctx = await signedIn(browser, "karthik"), p = await ctx.newPage();
  await p.goto("/search"); await settle(p); await p.getByRole("searchbox", { name: "Search" }).fill("Anjali"); await p.getByRole("link", { name: /Anjali Sharma/ }).first().click();
  const how = p.getByRole("region", { name: "How you're related" }); await expect(how).toBeVisible();
  const y = async (name: string) => (await how.getByRole("link", { name: new RegExp(name) }).boundingBox())!.y;
  expect(await y("Radha")).toBeLessThan(await y("You")); expect(Math.abs((await y("Radha")) - (await y("Deepa")))).toBeLessThan(2); expect(await y("Anjali")).toBeGreaterThan(await y("Deepa"));
  await expect(p.getByRole("button", { name: "Add friend" })).toBeVisible();
  await expect(p.getByRole("region", { name: "Mutual friends" }).getByRole("link", { name: /Farah/ })).toBeVisible();
  await p.setViewportSize({ width: 360, height: 740 });
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  expect((await p.getByRole("button", { name: "Add friend" }).boundingBox())!.width).toBeLessThan(340);
  await ctx.close();
});
test("someone can stop strangers finding them", async ({ browser }) => {
  const ctx = await signedIn(browser, "arjun"), p = await ctx.newPage(), sw = p.getByRole("switch", { name: /People who aren't relatives can find me/ });
  await p.goto("/settings?view=privacy"); await settle(p); await expect(sw).toBeChecked(); await sw.click(); await expect(sw).not.toBeChecked();
  await p.reload(); await settle(p); await expect(sw).not.toBeChecked(); await sw.click(); await expect(sw).toBeChecked(); await ctx.close();
});
for (const width of [1024, 1280, 1600]) test(`the theme button sits at the top right, clear of everything, not in the menu: ${width}`, async ({ browser }) => {
  const ctx = await signedIn(browser, width === 1280 ? "arjun" : "farah", { viewport: { width, height: 800 } }), p = await ctx.newPage(), theme = p.getByRole("button", { name: /Use (dark|light) theme/ }).filter({ visible: true });
  for (const path of ["/", "/friends", "/families", "/events", "/tree", "/april", "/april/voice", "/messages"]) {
    await p.goto(path); await settle(p); await expect(theme, path).toHaveCount(1); await expect(p.getByRole("complementary").first().getByRole("button")).toHaveCount(0);
    const box = (await theme.boundingBox())!; expect(box.x + box.width, path).toBeGreaterThan(width - 40); expect(box.y, path).toBeLessThan(60);
    // Whatever is under its corners must be the button itself or an empty background, never another control.
    const others = await p.locator("#main :is(a,button,input,select)").evaluateAll((els, b) => els.map((e) => ({ r: e.getBoundingClientRect(), n: e.getAttribute("aria-label") ?? e.textContent })).filter(({ r, n }) => r.width && !/Use (dark|light) theme/.test(n ?? "") && r.left < b.x + b.width && r.right > b.x && r.top < b.y + b.height && r.bottom > b.y).map(({ n }) => n), box);
    expect(others, path).toEqual([]);
  }
  await ctx.close();
});
