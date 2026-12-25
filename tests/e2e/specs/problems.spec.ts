import { expect, signedIn, test } from "../fixtures";

test("a wrong password opens a pop-up that Close and Escape dismiss", async ({ page }) => {
  await page.goto("/signin");
  const box = page.getByRole("alertdialog");
  for (const close of ["button", "key"] as const) {
    await page.getByLabel("Email or phone").fill("nobody-here@example.com");
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(box).toBeVisible();
    if (close === "button") await box.getByRole("button", { name: "Close" }).click(); else await page.keyboard.press("Escape");
    await expect(box).toHaveCount(0);
  }
  await expect(page.getByLabel("Password")).toHaveValue("not-the-password");
});

test("a page that can't load says so once, and Try again brings it back", async ({ browser }) => {
  const ctx = await signedIn(browser, "ananya"), page = await ctx.newPage();
  await page.route("**/api/v1/calls*", (r) => r.fulfill({ status: 400, json: { error: { code: "test", message: "Calls are resting.", details: {} } } }));
  await page.goto("/calls");
  const box = page.getByRole("alertdialog");
  await expect(box).toContainText("Calls are resting.");
  await page.unroute("**/api/v1/calls*");
  await box.getByRole("button", { name: "Try again" }).click();
  await expect(box).toHaveCount(0);
  await expect(page.getByText("This couldn't be loaded.")).toHaveCount(0);
  await ctx.close();
});
