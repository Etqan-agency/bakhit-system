import { expect, type Page, test } from "@playwright/test";
import { signIn } from "./helpers";

async function open(page: Page, who: string, path: string) {
  await signIn(page, `${who}@abdallah-bakhit.com`);
  await expect(page).toHaveURL(/\/board$/);
  await page.goto(path);
}
const toast = (page: Page) => page.locator(".toast:not([inert])");

test("from the queue, through tasks and two issues, and back when one returns", async ({ page, browser }) => {
  await open(page, "operations", "/pipeline/operations?tab=queue");
  // BR-09: the expired one is there, last, and cannot be taken.
  const last = page.locator("tbody tr").last();
  await expect(last).toContainText("محتاج تجديد");
  await expect(last.getByRole("button", { name: "استلام" })).toHaveCount(0);
  const first = page.locator("tbody tr").first();
  const name = (await first.locator("strong").first().textContent()) as string;
  await first.getByRole("button", { name: "استلام" }).click();
  await expect(toast(page)).toContainText(`${name} بقى معاك`);
  await expect(page.locator("tbody tr", { hasText: name })).toHaveCount(0);

  await page.getByRole("tab", { name: "عملائي" }).click();
  await page.locator("tbody").getByRole("button", { name }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("button", { name: "مهمة جديدة" }).click();
  await drawer.getByLabel("المهمة").selectOption({ label: "حاجة تانية…" });
  await drawer.getByLabel("اكتبها").fill("مهمة الرحلة");
  await drawer.getByRole("button", { name: "ضيف", exact: true }).click();
  const task = drawer.getByRole("checkbox", { name: "مهمة الرحلة" });
  await expect(task).toBeVisible();
  await task.click();
  await expect(drawer.getByText("اللي خلص: مهمة واحدة")).toBeVisible();

  const raise = page.getByRole("dialog", { name: "مشكلة تقنية جديدة" });
  for (const title of ["مشكلة أولى", "مشكلة تانية"]) {
    await drawer.getByRole("button", { name: "ارفع مشكلة" }).click();
    await raise.getByLabel("إيه اللي حصل؟").fill(title);
    await raise.getByRole("button", { name: "ارفعها" }).click();
    await expect(raise).toBeHidden();
    await expect(drawer.getByText(title)).toBeVisible();
  }

  // The specialist takes one and gets both. The customer stays until the second is solved.
  const expert = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await open(expert, "technical", "/pipeline/issues");
  const card = (title: string) => expert.locator("article", { hasText: title });
  await card("مشكلة أولى").getByRole("button", { name: "استلام" }).click();
  await expect(card("مشكلة أولى")).toHaveCount(0);
  await expert.getByRole("tab", { name: "مشكلاتي" }).click();
  await expect(card("مشكلة تانية")).toBeVisible();
  await card("مشكلة أولى").getByRole("button", { name: "اتحلت" }).click();
  await expect(toast(expert)).toContainText("لسه فاضل مشكلة واحدة");
  await expert.getByRole("tab", { name: "عملاء عندي" }).click();
  await expect(expert.getByRole("button", { name })).toBeVisible();
  await expert.getByRole("tab", { name: "مشكلاتي" }).click();
  await card("مشكلة تانية").getByRole("button", { name: "اتحلت" }).click();
  await expect(toast(expert)).toContainText("آخر مشكلة");
  await expert.getByRole("tab", { name: "عملاء عندي" }).click();
  await expect(expert.getByRole("button", { name })).toHaveCount(0);

  // BR-13: operations hears about it, and sends one back.
  await page.goto("/board");
  const news = page.locator(".stat-row", { hasText: "حل «مشكلة تانية»" });
  await news.getByRole("link", { name }).click();
  await page.locator(".stat-row", { hasText: "مشكلة تانية" }).getByRole("button", { name: "رجعت تاني" }).click();
  await expect(toast(page)).toContainText("اتفتحت تاني");
  await expert.goto("/pipeline/issues?tab=mine");
  await expect(card("مشكلة تانية")).toContainText("رجعت بعد ما اتحلت");
});
