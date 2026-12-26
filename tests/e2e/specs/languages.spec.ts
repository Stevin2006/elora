import { expect, settle, signedIn, test } from "../fixtures";
// Each demo person has a small sign-in allowance, and Ananya's is used up by the other files.
// Three tests change or read Karthik's translation choices, so this file runs one test at a time.
test.describe.configure({ mode: "default" });
test("a relative's Tamil is shown in English, with the original one press away", async ({ browser }) => {
  const ctx = await signedIn(browser, "karthik"), p = await ctx.newPage(), english = p.getByText("Yes, the house with the veranda is good. Thatha will like it.");
  await p.goto("/messages"); await settle(p);
  await p.locator("a[href^='/messages/']").filter({ hasText: "Iyer Family" }).first().click();
  await expect(english).toBeVisible(); await expect(p.getByText(/Translated from தமிழ்/).first()).toBeVisible();
  await p.getByRole("button", { name: "Show original" }).first().click();
  await expect(p.getByText(/வராண்டா உள்ள வீடு நல்லது/)).toBeVisible(); await expect(english).toHaveCount(0);
  await p.getByRole("button", { name: "Show translation" }).first().click(); await expect(english).toBeVisible();
  await ctx.close();
});
test("with automatic translation off, one message is translated from its menu", async ({ browser }) => {
  const ctx = await signedIn(browser, "karthik"), p = await ctx.newPage(), english = p.getByText("Yes, the house with the veranda is good. Thatha will like it.");
  const token = ((await (await ctx.request.post("/session/refresh", { headers: { origin: process.env.E2E_BASE_URL ?? "http://localhost:3000" } })).json()) as { access_token: string }).access_token;
  const url = `${process.env.E2E_API_URL ?? "http://localhost:8000"}/api/v1/users/me/languages`, headers = { Authorization: `Bearer ${token}` }, now = await (await ctx.request.get(url, { headers })).json();
  const auto = async (on: boolean) => expect((await ctx.request.put(url, { headers, data: { preferred_language: now.preferred_language, communication_language: now.communication_language, translate_messages: now.translate_messages, translate_voice: now.translate_voice, auto_translate_text: on } })).ok()).toBe(true);
  await auto(false);
  try {
    await p.goto("/messages"); await settle(p);
    await p.locator("a[href^='/messages/']").filter({ hasText: "Iyer Family" }).first().click();
    const tamil = p.locator("div[id^=m]").filter({ hasText: "வராண்டா உள்ள வீடு நல்லது" }); await expect(tamil).toBeVisible(); await expect(english).toHaveCount(0);
    await tamil.hover(); await tamil.getByRole("button", { name: "Message options" }).click(); await p.getByRole("menuitem", { name: "Translate" }).click();
    await expect(english).toBeVisible(); await p.reload(); await expect(english).toBeVisible();
  } finally { await auto(true); }
  await ctx.close();
});
test("automatic translation can be switched off in one chat only", async ({ browser }) => {
  const ctx = await signedIn(browser, "karthik"), p = await ctx.newPage(), english = p.getByText("Yes, the house with the veranda is good. Thatha will like it."), text = p.getByRole("switch", { name: "Translate chat messages automatically" });
  await p.goto("/messages"); await settle(p);
  await p.locator("a[href^='/messages/']").filter({ hasText: "Iyer Family" }).first().click(); await expect(english).toBeVisible();
  const details = async () => { await p.getByRole("button", { name: "Chat details" }).click(); await expect(text).toBeVisible(); };
  await details(); await expect(p.getByRole("switch", { name: "Translate voice messages automatically" })).toBeChecked();
  await text.click(); await expect(text).not.toBeChecked(); await p.keyboard.press("Escape");
  await expect(english).toHaveCount(0); await p.reload(); await expect(p.getByText(/வராண்டா உள்ள வீடு நல்லது/)).toBeVisible(); await expect(english).toHaveCount(0);
  await details(); await text.click(); await expect(text).toBeChecked(); await p.keyboard.press("Escape"); await expect(english).toBeVisible();
  await ctx.close();
});
test("app language and communication language are chosen separately", async ({ browser }) => {
  const ctx = await signedIn(browser, "rajeev"), p = await ctx.newPage(), talk = () => p.locator("form select").nth(1), app = () => p.locator("form select").first();
  await p.goto("/settings?view=language"); await settle(p);
  const before = [await app().inputValue(), await talk().inputValue()];
  await talk().selectOption("kn-IN"); await p.locator("form button[type=submit]").click();
  await expect.poll(async () => { await p.reload(); await settle(p); return [await app().inputValue(), await talk().inputValue()]; }).toEqual([before[0], "kn-IN"]);
  await talk().selectOption(before[1]!); await p.locator("form button[type=submit]").click();
  await expect.poll(async () => { await p.reload(); await settle(p); return talk().inputValue(); }).toBe(before[1]);
  await ctx.close();
});
for (const [name, viewport] of [["computer", { width: 1280, height: 800 }], ["phone", { width: 390, height: 844 }]] as const)
  test(`one press turns the page black, and it stays black: ${name}`, async ({ browser }) => {
    const ctx = await signedIn(browser, "anjali", { viewport, colorScheme: "light" }), p = await ctx.newPage(), bg = () => p.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
    await p.goto("/"); await settle(p); expect(await bg()).not.toBe("rgb(0, 0, 0)");
    await p.getByRole("button", { name: /Use dark theme|काली थीम लगाएँ/ }).filter({ visible: true }).first().click(); await expect.poll(bg).toBe("rgb(0, 0, 0)");
    await p.reload(); await settle(p); expect(await bg()).toBe("rgb(0, 0, 0)");
    await p.getByRole("button", { name: /Use light theme|हल्की थीम लगाएँ/ }).filter({ visible: true }).first().click(); await expect.poll(bg).not.toBe("rgb(0, 0, 0)");
    await ctx.close();
  });
