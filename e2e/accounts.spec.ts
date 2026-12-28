import { expect, type Page, test } from "@playwright/test";
import { PNG, signIn } from "./helpers";

async function open(page: Page, who: string, path: string) {
  await signIn(page, `${who}@abdallah-bakhit.com`);
  await expect(page).toHaveURL(/\/board$/);
  await page.goto(path);
}
const toast = (page: Page) => page.locator(".toast:not([inert])");

test("a subscription about to end is followed up, then renewed", async ({ page }) => {
  await open(page, "relationship.manager", "/pipeline/accounts?tab=renewals");
  const row = page.locator("article", { hasText: "فاضل", hasNotText: "رفض" }).first();
  const name = (await row.getAttribute("aria-label")) as string;
  const mine = page.locator("article", { hasText: name });
  await row.getByRole("button", { name: "تابعته" }).click();
  await page.getByLabel("قال إيه؟").fill("موافق على سنة");
  await page.getByRole("button", { name: "احفظ" }).click();
  await expect(toast(page)).toContainText("المتابعة اتسجّلت");
  await expect(mine).toContainText("موافق على سنة");

  await mine.getByRole("button", { name: "جدّد" }).click();
  const ask = page.getByRole("dialog", { name: "تجديد الاشتراك" });
  await expect(ask.getByLabel("الخطة").locator("option", { hasText: "لمرة واحدة" })).toHaveCount(0);
  await ask.getByLabel("القيمة بالجنيه").fill("9000");
  await ask.getByRole("button", { name: "جدّد" }).click();
  await expect(ask.getByRole("alert")).toHaveText("ارفع إيصال الدفع.");
  await ask.locator("input[type=file]").setInputFiles({ name: "تجديد.png", mimeType: "image/png", buffer: PNG });
  await ask.getByRole("button", { name: "جدّد" }).click();
  await expect(toast(page)).toContainText("الاشتراك اتجدد");
  await expect(mine).toHaveCount(0);

  await page.goto("/pipeline/accounts");
  await page.locator("tbody").getByRole("link", { name }).click();
  await expect(page).toHaveURL(/tab=subscription/);
  await expect(page.getByRole("heading", { name: "السجل" })).toBeVisible();
  await page.getByRole("tab", { name: "الدفعات" }).click();
  await expect(page.getByRole("article").filter({ hasText: "9,000" })).toBeVisible();
});

test("a monthly report goes from operations to the account manager and out", async ({ page, browser }) => {
  await open(page, "operations.manager", "/pipeline/operations?tab=reports");
  const waiting = page.locator(".stat-row", { has: page.getByRole("button", { name: "اكتبه" }) }).first();
  const name = (await waiting.locator("strong").textContent()) as string;
  await waiting.getByRole("button", { name: "اكتبه" }).click();
  const report = page.getByRole("dialog");
  await report.getByLabel("الأداء").fill("المكالمات زادت 20%");
  // Closing asks first, and what was written is still there.
  const sure = page.getByRole("dialog", { name: "تقفل من غير ما تحفظ؟" });
  await page.keyboard.press("Escape");
  await sure.getByRole("button", { name: "كمّل كتابة" }).click();
  await expect(sure).toHaveCount(0);
  await expect(report.getByLabel("الأداء")).toHaveValue("المكالمات زادت 20%");
  await expect(report.getByLabel("الأداء")).toBeFocused();
  await report.getByRole("button", { name: "إغلاق" }).click();
  await sure.getByRole("button", { name: "اقفل من غير حفظ" }).click();
  await expect(report).toHaveCount(0);
  await waiting.getByRole("button", { name: "اكتبه" }).click();
  await expect(report.getByLabel("الأداء")).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(report).toHaveCount(0);
  await waiting.getByRole("button", { name: "اكتبه" }).click();
  await report.getByLabel("الأداء").fill("المكالمات زادت 20%");
  await report.getByLabel("الأعمال اللي اتنفذت").fill("نشرنا 4 بوستات");
  await report.getByRole("button", { name: "خلص، ابعته للمراجعة" }).click();
  await expect(toast(page)).toContainText("التقرير وصل لمدير الحساب");
  await expect(page.locator(".stat-row", { hasText: name })).toHaveCount(0);

  const manager = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await open(manager, "relationship.manager", "/pipeline/accounts?tab=reports");
  await manager.getByRole("region", { name: "جاهز من التشغيل" }).getByRole("button", { name }).click();
  await expect(manager.getByLabel("الأداء")).toHaveValue("المكالمات زادت 20%");
  await manager.getByRole("button", { name: "بعته للعميل" }).click();
  await expect(toast(manager)).toContainText("اتبعت للعميل");
  await expect(manager.getByRole("region", { name: "اتبعت للعميل" }).getByRole("button", { name })).toBeVisible();
});

test("collections confirms a payment, and takes it back", async ({ page }) => {
  await open(page, "collections", "/collections");
  const row = page.locator("article").first();
  const label = (await row.getAttribute("aria-label")) as string;
  const mine = page.getByRole("article", { name: label });
  await row.getByRole("button", { name: "تأكيد استلام" }).click();
  await page.getByLabel("طريقة الدفع").selectOption("إنستاباي");
  await page.getByRole("button", { name: "الفلوس وصلت" }).click();
  await expect(toast(page)).toContainText("اتأكد استلام");
  await expect(mine).toHaveCount(0);

  await page.goto("/collections/received");
  await expect(mine).toContainText("إنستاباي");
  const file = await page.request.get("/api/collections/export?period=month");
  expect(file.status()).toBe(200);
  expect(file.headers()["content-type"]).toContain("spreadsheet");
  await mine.getByRole("button", { name: "إلغاء التأكيد" }).click();
  await expect(toast(page)).toContainText("رجعت مستحقة");
  await expect(mine).toHaveCount(0);
  await page.goto("/collections");
  await expect(mine).toBeVisible();
});
