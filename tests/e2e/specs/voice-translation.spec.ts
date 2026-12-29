import { expect, settle, signedIn, test } from "../fixtures";
/** The server side is tested in services/api/tests/test_translation.py. Here the screens, with some answers made up,
 * because this stack has no key and so offers neither translation nor voice copying. */
const shots = process.env.E2E_SHOTS ?? "/tmp";
test("switching my voice on asks for it first, and Settings no longer has the other switch", async ({ browser }) => {
  const page = await (await signedIn(browser, "karthik")).newPage(); let on = false, sent = 0;
  await page.route("**/api/v1/users/me/languages", async (r) => { const res = await r.fetch(); return r.fulfill({ response: res, json: { ...(await res.json()), available: true, voice_available: true, translate_voice: on } }); });
  await page.route("**/api/v1/users/me/translation-voice/phrase", (r) => { const { language } = r.request().postDataJSON() as { language: string }; return r.fulfill({ json: { language, text: `My number is 4821. Sentence in ${language}`, expires_at: new Date(Date.now() + 300_000).toISOString() } }); });
  await page.route("**/api/v1/users/me/translation-voice", (r) => { if (r.request().method() === "DELETE") on = false; else { sent++; on = true; expect(r.request().postDataJSON()).toMatchObject({ i_consent: true }); } return r.fulfill({ json: { ok: true } }); });
  await page.goto("/settings?view=language"); await settle(page);
  const voice = page.getByRole("switch", { name: "Speak translations in my voice", includeHidden: true }); await expect(voice).not.toBeChecked(); await expect(page.getByText("Translate my messages")).toHaveCount(0);
  await page.screenshot({ path: `${shots}/voice-settings.png`, fullPage: true });
  await voice.click(); const box = page.getByRole("dialog"); await expect(box.getByText(/also lets Sarvam AI translate/)).toBeVisible(); await expect(voice).not.toBeChecked(); // opening it isn't a yes
  await page.screenshot({ path: `${shots}/voice-meaning.png` });
  await box.getByRole("button", { name: "Continue to the sentence" }).click(); await expect(box.getByText(/My number is 4821/)).toBeVisible();
  const use = box.getByRole("button", { name: "Use my voice" }); await expect(use).toBeDisabled();
  await box.getByRole("button", { name: "Record", exact: true }).click(); await page.waitForTimeout(1500); await box.getByRole("button", { name: "Stop" }).click();
  await page.screenshot({ path: `${shots}/voice-sentence.png` });
  await use.click(); await expect(box).toHaveCount(0); await expect(voice).toBeChecked(); expect(sent).toBe(1);
  await voice.click(); await expect(voice).not.toBeChecked(); await expect(page.getByRole("dialog")).toHaveCount(0); // off needs no questions
});
for (const [answer, allow] of [["Yes, translate", true], ["No, keep my words as they are", false]] as const)
  test(`a chat asks once whether my words may be translated: ${answer}`, async ({ browser }) => {
    const page = await (await signedIn(browser, "karthik", allow ? {} : { viewport: { width: 390, height: 844 } })).newPage(), said: boolean[] = [];
    await page.route(/\/api\/v1\/conversations\/[0-9a-f-]+$/, async (r) => { const res = await r.fetch(); return r.fulfill({ response: res, json: { ...(await res.json()), ask_translation: !said.length } }); });
    await page.route("**/api/v1/users/me/translate-messages", (r) => { said.push((r.request().postDataJSON() as { allow: boolean }).allow); return r.fulfill({ json: { ok: true } }); });
    await page.goto("/messages"); await settle(page); await page.getByRole("link", { name: /Ananya/ }).first().click();
    const ask = page.getByText(/May Elora translate what you write and say/); await expect(ask).toBeVisible(); await expect(page.getByLabel("Write a message")).toBeVisible();
    await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/ask-${allow}.png` });
    await page.getByRole("button", { name: answer }).click(); await expect(ask).toHaveCount(0); expect(said).toEqual([allow]);
  });
test("the permission to translate can be changed in a chat's details", async ({ browser }) => {
  const page = await (await signedIn(browser, "karthik")).newPage(); let on = true;
  await page.route("**/api/v1/users/me/languages", async (r) => { const res = await r.fetch(); return r.fulfill({ response: res, json: { ...(await res.json()), available: true, translate_messages: on } }); });
  await page.route("**/api/v1/users/me/translate-messages", (r) => { on = (r.request().postDataJSON() as { allow: boolean }).allow; return r.fulfill({ json: { ok: true } }); });
  await page.goto("/messages"); await settle(page); await page.getByRole("link", { name: /Ananya/ }).first().click(); await page.getByRole("button", { name: "Chat details" }).click();
  const box = page.getByRole("switch", { name: "Translate what I write and say" }); await expect(box).toBeChecked(); await box.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shots}/details.png` });
  await box.click(); await expect(box).not.toBeChecked(); expect(on).toBe(false);
});
