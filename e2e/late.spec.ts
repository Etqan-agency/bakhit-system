import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

/** What waited too long, from the limit in the settings to a nudge to whoever has it */
test("a limit is moved, and what is past it shows up", async ({ page, browser }) => {
  await signIn(page, "gm@abdallah-bakhit.com");
  await expect(page).toHaveURL(/\/board$/);
  await page.goto("/team/settings");
  const limits = page.getByRole("form", { name: "حدود الوقت" });
  await limits.getByLabel(/^التجهيز/).fill("1");
  // Every day is a working day, so the test says the same thing on a Saturday.
  await limits.getByLabel("الجمعة").uncheck();
  await limits.getByLabel("السبت").uncheck();
  await limits.getByRole("button", { name: "حفظ" }).click();
  await expect(page.getByText("اتحفظت")).toBeVisible();
  await page.reload();
  await expect(limits.getByLabel(/^التجهيز/)).toHaveValue("1");

  await page.getByRole("link", { name: "لوحتي" }).first().click();
  await page.getByRole("link", { name: "عدّى وقته" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "عدّى وقته" })).toBeVisible();
  await page.getByRole("tab", { name: /^التجهيز/ }).click();
  const row = page.getByRole("row", { name: /التجهيز ما خلصش/ }).first();
  await expect(row).toContainText("الحد يوم شغل");
  await row.getByRole("button", { name: /^نكزة/ }).click();
  await page.getByRole("button", { name: "ابعت", exact: true }).click();
  await expect(page.getByText(/^وصلت لـ/)).toBeVisible();

  // An employee has their own list of work, not the list of everybody who is late.
  const seller = await browser.newPage();
  await signIn(seller, "sales@abdallah-bakhit.com");
  await expect(seller).toHaveURL(/\/board$/);
  await expect(seller.getByRole("link", { name: "عدّى وقته" })).toHaveCount(0);
  expect((await seller.request.get("/board/late")).status()).toBe(404);
  await seller.close();
});
