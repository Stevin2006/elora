import { expect, settle, signedIn, test } from "../fixtures";
// Radha belongs to her husband's family and her parents'. Suresh is only in his own. He leaves again at the end, so this can be repeated.
test("a husband is asked to join his wife's family, and is in it only once he accepts", async ({ browser }) => {
  const [a, b] = await Promise.all([signedIn(browser, "radha"), signedIn(browser, "suresh")]), radha = await a.newPage(), suresh = await b.newPage();
  await Promise.all([radha.goto("/families?view=invitations"), suresh.goto("/families?view=invitations")]); await settle(radha); await settle(suresh);
  const hers = suresh.locator("#main").getByRole("link", { name: /^Menon Tharavad/ }), line = (text: string) => radha.getByRole("listitem").filter({ hasText: text });
  await expect(hers).toHaveCount(0);
  const hint = line("Suresh Raghavan is your husband, but isn't in Menon Tharavad."), ask = /Ask to join|ചേരാൻ ആവശ്യപ്പെടൂ/;
  await hint.getByRole("button", { name: ask }).click();
  const request = suresh.getByRole("listitem").filter({ hasText: "Radha Suresh asks you to join Menon Tharavad as Radha Suresh's husband." });
  await expect(request).toBeVisible(); await expect(hers).toHaveCount(0); // arrives without a reload, and opens nothing yet
  if (process.env.E2E_SHOTS) await suresh.screenshot({ path: `${process.env.E2E_SHOTS}/family-request.png` });
  await line("You asked Suresh Raghavan to join").getByRole("button", { name: /Cancel request|അഭ്യർത്ഥന റദ്ദാക്കൂ/ }).click(); await expect(request).toHaveCount(0);
  await hint.getByRole("button", { name: ask }).click();
  await request.getByRole("button", { name: /Accept|ஏற்றுக்கொள்/ }).click();
  await expect(request).toHaveCount(0); await expect(line("You asked Suresh Raghavan to join")).toHaveCount(0);
  await suresh.goto("/families"); await hers.click(); await expect(suresh.getByRole("listitem").filter({ hasText: "Radha Suresh" })).toBeVisible();
  await suresh.getByRole("button", { name: "Family options" }).click(); await suresh.getByRole("menuitem", { name: "Leave family" }).click();
  await suresh.getByRole("alertdialog").or(suresh.getByRole("dialog")).getByRole("button", { name: "Leave family" }).click();
  await expect(suresh).toHaveURL(/\/families$/); await expect(hers).toHaveCount(0);
  await a.close(); await b.close();
});
test("the window beside the tree shows everything, however far away the relative is", async ({ browser }) => {
  const ctx = await signedIn(browser, "karthik", { viewport: { width: 1280, height: 800 } }), p = await ctx.newPage();
  await p.goto("/tree"); await settle(p); await expect(p.getByText("Family requests")).toHaveCount(0); // those have their own section
  await p.getByRole("searchbox", { name: "Find someone in the tree" }).fill("Diya"); await p.keyboard.press("Enter");
  const beside = p.getByRole("complementary", { name: "Selected relative" });
  await expect(beside).toContainText("making her your"); await expect(beside).toContainText("sister-in-law");
  await expect.poll(() => beside.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  await expect.poll(() => beside.locator(".overflow-x-auto").first().evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/tree-window.png` });
  await ctx.close();
});
