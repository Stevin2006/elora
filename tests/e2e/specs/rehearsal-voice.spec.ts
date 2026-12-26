import { expect, settle, signedIn, test } from "../fixtures";
/** The server side is tested in services/api/tests/test_rehearsal_voice.py. Here the screens, with the answers made up,
 * because this stack has no key and so offers no voice copying. */
const person = "**/api/v1/rehearsal-voice/*";
test("a rehearsal offers to ask for the partner's voice, then waits for the answer", async ({ browser }) => {
  const page = await (await signedIn(browser, "karthik")).newPage(); let state = "NONE", asked = 0;
  await page.route(person, (r) => { if (r.request().method() === "POST") { asked++; state = "ASKED"; } return r.fulfill({ status: 200, json: { state, expires_at: "2027-03-25T10:00:00Z", conversation_id: null } }); });
  await page.route("**/api/v1/april/status", (r) => r.fulfill({ json: { mode: "sarvam", voice: true, cloning: true } }));
  await page.goto("/messages"); await settle(page); await page.getByRole("link", { name: /Ananya/ }).first().click(); await page.getByRole("link", { name: "Rehearse" }).click();
  await expect(page.getByText("Hear it in Ananya's voice")).toBeVisible(); await page.getByRole("button", { name: "Ask for their voice" }).click();
  await expect(page.getByText("Waiting for Ananya's answer")).toBeVisible(); expect(asked).toBe(1);
  state = "READY"; await page.reload(); await expect(page.getByRole("switch", { name: "Hear it in Ananya's voice" })).toBeChecked(); await expect(page.getByText(/Ananya can stop it at any time/)).toBeVisible();
});
test("the sentence to read aloud is in the language used with April, and can be changed", async ({ browser }) => {
  const page = await (await signedIn(browser, "karthik")).newPage(), asked: string[] = [], id = "22222222-2222-4222-8222-222222222222";
  await page.route("**/api/v1/users/me", async (r) => { const res = await r.fetch(); return r.fulfill({ response: res, json: { ...(await res.json()), preferred_language: "en-IN", communication_language: "ta-IN" } }); });
  await page.route(/\/conversations\/[^/]+\/messages/, async (r) => {
    if (r.request().method() !== "GET") return r.fallback();
    const res = await r.fetch(), body = await res.json(), last = body.items.reduce((x: { seq: number }, y: { seq: number }) => (y.seq > x.seq ? y : x)), theirs = body.items.find((m: { mine: boolean }) => !m.mine);
    return r.fulfill({ response: res, json: { ...body, items: body.items.map((m: { seq: number }) => (m.seq === last.seq ? { ...last, kind: "REHEARSAL", mine: false, sender: theirs?.sender ?? last.sender, data: { consent_id: id, status: "PENDING", expires_at: "2027-03-25T10:00:00Z" } } : m)) } });
  });
  await page.route("**/rehearsal-voice/*/phrase", (r) => { const { language } = r.request().postDataJSON() as { language: string }; asked.push(language); return r.fulfill({ json: { language, text: `Sentence in ${language}`, expires_at: new Date(Date.now() + 300_000).toISOString() } }); });
  await page.goto("/messages"); await settle(page); await page.getByRole("link", { name: /Ananya/ }).first().click();
  await page.getByRole("button", { name: "See what this means" }).click(); const pick = page.getByLabel("Language to read in");
  await expect(pick).toHaveValue("ta-IN"); await expect(page.getByText(/90 நாள்ல இது முடிஞ்சிடும்/)).toBeVisible(); // explained in it too
  await page.getByRole("button", { name: "Continue to the sentence" }).click(); await expect(page.getByText("Sentence in ta-IN")).toBeVisible();
  await pick.selectOption("te-IN"); await expect(page.getByText("Sentence in te-IN")).toBeVisible(); expect(asked).toEqual(["ta-IN", "te-IN"]);
});
test("the switch for writing down calls is remembered, and is nobody else's", async ({ browser }) => {
  const ctx = await signedIn(browser, "karthik"), page = await ctx.newPage(), name = "Write down my calls here for April";
  const open = async (p: typeof page, who: RegExp) => { await p.goto("/messages"); await settle(p); await p.getByRole("link", { name: who }).first().click(); await p.getByRole("button", { name: "Chat details" }).click(); };
  await open(page, /Ananya/); const box = page.getByRole("switch", { name }); await expect(box).not.toBeChecked();
  const saved = page.waitForResponse((r) => r.url().includes("/settings") && r.request().method() === "PATCH"); await box.click(); expect((await saved).ok()).toBe(true);
  await open(page, /Ananya/); await expect(page.getByRole("switch", { name })).toBeChecked(); await expect(page.getByText("calls with April")).toHaveCount(1); // only on my own line
});
test("plans April found are on the calendar for their owner alone", async ({ browser }) => {
  const page = await (await signedIn(browser, "arjun")).newPage(), day = new Date(Date.now() + 86_400_000), date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  await page.route("**/api/v1/events/suggestions", (r) => r.fulfill({ json: [{ memory_id: "11111111-1111-4111-8111-111111111111", text: "Lunch at the lake", date, time: "13:00" }] }));
  await page.goto("/events"); await settle(page); const mine = page.getByRole("region", { name: "Your plans" });
  await expect(mine.getByText("Lunch at the lake")).toBeVisible(); await expect(mine.getByText(/at 1:00 pm/i)).toBeVisible(); await expect(mine.getByText(/Only you see them/)).toBeVisible();
  await mine.getByRole("button", { name: "Share with family" }).click(); await expect(page.getByLabel("Time")).toHaveValue("13:00");
  await page.goto("/events?view=calendar"); await expect(page.getByRole("button", { name: /Lunch at the lake/ })).toBeVisible();
});
test("only the side that was switched on is written down, both people are told, and one press stops it", async ({ browser }) => {
  test.setTimeout(80_000);
  const a = await signedIn(browser, "venkat"), b = await signedIn(browser, "latha"), p = await a.newPage(), q = await b.newPage();
  await p.goto("/search"); await p.getByRole("searchbox").fill("Latha"); await p.getByRole("link", { name: /Latha/ }).first().click();
  await p.locator("#main").getByRole("button", { name: /^(Message|செய்தி)$/ }).click(); await expect(p).toHaveURL(/\/messages\//);
  await p.getByRole("button", { name: "Chat details" }).click(); const saved = p.waitForResponse((r) => r.url().includes("/settings") && r.request().method() === "PATCH");
  await p.getByRole("switch", { name: /Write down my calls|அழைப்பு/ }).click(); expect((await saved).ok()).toBe(true);
  await p.reload(); await settle(p); await q.goto("/"); await settle(q);
  await p.getByRole("button", { name: "Call", exact: true }).click(); await p.getByRole("button", { name: /Audio call|Voice call|குரல் அழைப்பு/ }).click();
  await q.getByRole("alertdialog", { name: /calling/ }).getByRole("button", { name: "Answer" }).click();
  await expect(p.getByText("April is writing down your side")).toBeVisible({ timeout: 20_000 }); await expect(q.getByText("April is writing down Venkat's side")).toBeVisible();
  await expect(q.getByRole("button", { name: "Not this call" })).toHaveCount(0);
  await p.screenshot({ path: `${process.env.E2E_SCRATCH ?? "/tmp"}/call-side.png` });
  await p.getByRole("button", { name: "Not this call" }).click(); await expect(p.getByText("April is writing down")).toHaveCount(0); await expect(q.getByText("April is writing down")).toHaveCount(0);
  await q.getByRole("button", { name: "End", exact: true }).click(); await a.close(); await b.close();
});
