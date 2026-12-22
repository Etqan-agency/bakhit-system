import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

/** A day of work: coming, timing a task, leaving, and the manager putting yesterday right. */
test("an employee's hours and the manager's correction", async ({ page, browser }) => {
  await signIn(page, "technical@abdallah-bakhit.com");
  await expect(page).toHaveURL(/\/board$/);
  const clock = page.getByRole("button", { name: /^وقتي/ });
  await clock.click();
  await page.getByRole("button", { name: "ابدأ الشغل" }).click();
  await expect(page.getByRole("button", { name: "وقتي: إنت في الشغل" })).toBeVisible();
  await page.keyboard.press("Escape");

  // From the menu of a task, and the clock says what it is on.
  const task = page.getByRole("button", { name: /^خطوات: / }).first();
  await task.click();
  await page.getByRole("menuitem", { name: "ابدأ العدّاد عليها" }).click();
  await expect(page.getByRole("button", { name: /^وقتي: العدّاد شغال على/ })).toBeVisible();
  await clock.click();
  await page.getByRole("button", { name: "انصراف" }).click();
  await expect(page.getByRole("button", { name: "وقتي: لسه ما بدأتش" })).toBeVisible();
  await expect(page.getByRole("button", { name: "رجعت للشغل" })).toBeVisible();

  // One's own hours are there to read, not to change.
  await page.getByRole("link", { name: "وقتي الأسبوع ده" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "وقتي" })).toBeVisible();
  await expect(page.getByRole("button", { name: "ضيف وقت ناقص" })).toHaveCount(0);

  const manager = await browser.newPage();
  await signIn(manager, "operations.manager@abdallah-bakhit.com");
  await expect(manager).toHaveURL(/\/board$/);
  await manager.goto("/team/time");
  // Yesterday may belong to the week before.
  const person = manager.getByRole("link", { name: /مصطفى النجار/ });
  await person.click();
  const forgotten = manager.getByRole("button", { name: /ما سجّلش انصراف/ });
  await expect(manager.getByRole("heading", { level: 1, name: "مصطفى النجار" })).toBeVisible();
  await manager.getByRole("button", { name: "ضيف وقت ناقص" }).click();
  const dialog = manager.getByRole("dialog");
  await dialog.getByLabel("من الساعة").fill("00:01");
  await dialog.getByLabel("لحد الساعة").fill("00:02");
  await dialog.getByLabel("السبب").fill("كان عند عميل");
  await dialog.getByRole("button", { name: "احفظ" }).click();
  await expect(manager.getByText(/^الوقت اتصحّح/)).toBeVisible();
  await expect(manager.getByText(/عدّله/)).toBeVisible();
  if (await forgotten.count()) {
    await forgotten.click();
    await dialog.getByLabel("السبب").fill("سألته، مشي في ميعاده");
    await dialog.getByRole("button", { name: "احفظ" }).click();
    await expect(forgotten).toHaveCount(0);
  }
  await manager.close();

  // The person hears about it, and it takes them to that week.
  await page.goto("/board");
  await page.getByRole("button", { name: /^يحتاجك/ }).click();
  await expect(page.getByText(/عدّل وقتك يوم/).first()).toBeVisible();
});
