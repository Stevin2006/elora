import { expect, settle, signedIn, test } from "../fixtures";
test("a father lets his daughter practise with how he writes, in their chat, and takes it back", async ({ browser }) => {
  const view = { viewport: { width: 1280, height: 900 } }, [a, b] = await Promise.all([signedIn(browser, "suresh", view), signedIn(browser, "ananya", view)]), dad = await a.newPage(), her = await b.newPage();
  const details = async () => { await dad.goto("/messages"); await settle(dad); await dad.getByRole("link", { name: /Ananya/ }).first().click(); await dad.getByRole("button", { name: "Chat details" }).click(); };
  const flip = async (name: RegExp, on: boolean) => { const s = dad.getByRole("dialog").getByRole("switch", { name }); await expect(s).toBeEnabled(); if ((await s.getAttribute("aria-checked")) !== String(on)) await s.click(); await expect(s).toHaveAttribute("aria-checked", String(on)); };
  const style = /Let Ananya practise with how I write/, rehearse = async () => { await her.goto("/messages"); await settle(her); await her.getByRole("link", { name: /Suresh Raghavan/ }).first().click(); await her.getByRole("link", { name: "Rehearse" }).click(); await settle(her); };
  await rehearse(); await expect(her.getByText(/Suresh can let April use their messages and switch on .Let Ananya practise/)).toBeVisible(); await expect(her.getByRole("switch", { name: /Borrow how Suresh writes/ })).toHaveCount(0);
  if (process.env.E2E_SHOTS) await her.screenshot({ path: `${process.env.E2E_SHOTS}/style-not-yet.png` });
  await details(); await flip(/Let April use my messages here/, true); await flip(style, true);
  if (process.env.E2E_SHOTS) { await dad.getByRole("dialog").getByRole("switch", { name: style }).scrollIntoViewIfNeeded(); await dad.screenshot({ path: `${process.env.E2E_SHOTS}/style-switch.png` }); }
  await rehearse(); await expect(her.getByRole("switch", { name: /Borrow how Suresh writes/ })).toBeVisible();
  if (process.env.E2E_SHOTS) await her.screenshot({ path: `${process.env.E2E_SHOTS}/style-allowed.png` });
  await details(); await flip(style, false);
  await rehearse(); await expect(her.getByText(/Suresh can let April use their messages and switch on .Let Ananya practise/)).toBeVisible();
  await a.close(); await b.close();
});
