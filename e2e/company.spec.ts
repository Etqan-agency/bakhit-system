import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("the general manager reads the company, nobody else does", async ({ page, browser }) => {
  await signIn(page, "gm@abdallah-bakhit.com");
  await expect(page).toHaveURL(/\/board$/);
  await page.getByRole("link", { name: "أرقام الشركة" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "أرقام الشركة" })).toBeVisible();
  await expect(page.getByText(/ج.م في الشهر من \d+ عميل/)).toBeVisible();

  await page.getByRole("button", { name: "آخر 12 شهر" }).click();
  await expect(page).toHaveURL(/span=year/);
  await expect(page.getByRole("link", { name: /معمل الشروق للتحاليل/ })).toContainText("هيوفّر المصاريف");

  // The chart by keyboard: the last column says its month and its value.
  await page.getByRole("button", { name: "فلوس دخلت" }).click();
  const chart = page.getByRole("img", { name: /^فلوس دخلت/ });
  await chart.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(chart.locator(".tip")).toBeVisible();

  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Excel" }).click()]);
  expect(file.suggestedFilename()).toMatch(/^company-.*\.xlsx$/);

  const manager = await browser.newPage();
  await signIn(manager, "sales.manager@abdallah-bakhit.com");
  await expect(manager).toHaveURL(/\/board$/);
  await expect(manager.getByRole("link", { name: "أرقام الشركة" })).toHaveCount(0);
  expect((await manager.request.get("/board/company")).status()).toBe(404);
  expect((await manager.request.get("/api/company/export")).status()).toBe(404);
  await manager.close();
});
