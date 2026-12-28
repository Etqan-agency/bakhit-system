import { expect, type Locator, type Page, test } from "@playwright/test";
import { testEnv } from "../tests/env";
import { PNG, signIn } from "./helpers";

const NAME = "مطعم الرحلة الكاملة";

const lane = (page: Page, title: string) => page.getByRole("region", { name: title, exact: true });
const cardIn = (page: Page, title: string) => lane(page, title).locator("article", { hasText: NAME });
async function drag(page: Page, card: Locator, to: Locator) {
  await card.scrollIntoViewIfNeeded();
  const [from, target] = [await card.boundingBox(), await to.boundingBox()];
  if (!from || !target) throw new Error("Nothing to drag");
  await page.mouse.move(from.x + from.width / 2, from.y + 45);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 - 12, from.y + 50, { steps: 3 });
  await page.mouse.move(target.x + target.width / 2, Math.max(target.y, 0) + 90, { steps: 8 });
  await page.mouse.up();
}
async function open(page: Page, who: string, path: string) {
  await signIn(page, `${who}@abdallah-bakhit.com`);
  await expect(page).toHaveURL(/\/board$/);
  await page.goto(path);
}

test("from a website request to a finished onboarding", async ({ page, browser, request }) => {
  const send = (token: string) =>
    request.post("/api/leads", {
      headers: { Authorization: `Bearer ${token}` },
      data: { name: NAME, phone: "01288880001", branches: [{ name: "فرع الهرم" }], message: "محتاج عرض" },
    });
  expect((await send("wrong")).status()).toBe(401);
  expect((await send(testEnv.LEADS_TOKEN)).status()).toBe(201);

  // The manager hands it to a seller from the card.
  await open(page, "sales.manager", "/pipeline/sales");
  await cardIn(page, "عميل جديد").getByRole("button", { name: "توجيه" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").selectOption({ label: "كريم عبدالعزيز فؤاد" });
  await dialog.getByRole("button", { name: "إسناد" }).click();
  await expect(cardIn(page, "عميل جديد")).toContainText("كريم");

  // The seller drags it through, loses it, gets it back and wins it.
  const seller = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await open(seller, "sales", "/pipeline/sales");
  await drag(seller, cardIn(seller, "عميل جديد"), lane(seller, "متابعة"));
  await expect(cardIn(seller, "متابعة")).toBeVisible();
  await seller.reload();
  await drag(seller, cardIn(seller, "متابعة"), lane(seller, "صفقة خاسرة"));
  const ask = seller.getByRole("dialog");
  await ask.getByRole("combobox").selectOption({ label: "السعر" });
  await ask.getByRole("button", { name: "اقفل الصفقة" }).click();
  await expect(cardIn(seller, "صفقة خاسرة")).toContainText("السعر");
  // With the keyboard alone, which stays on the card in its new lane.
  await cardIn(seller, "صفقة خاسرة")
    .getByRole("button", { name: /^خطوات/ })
    .press("Enter");
  await seller.getByRole("menuitem", { name: "رجّعها للمتابعة" }).press("Enter");
  await expect(cardIn(seller, "متابعة")).toBeVisible();
  await expect(cardIn(seller, "متابعة").getByRole("button", { name: /^خطوات/ })).toBeFocused();

  await drag(seller, cardIn(seller, "متابعة"), lane(seller, "صفقة رابحة"));
  // Nobody picked a plan yet, so none is picked for them.
  await expect(ask.getByLabel("الخطة")).toHaveValue("");
  await ask.getByLabel("الخطة").selectOption({ label: "سنوي" });
  await ask.getByLabel("القيمة بالجنيه").fill("12,000");
  await ask.getByRole("button", { name: "سجّل الصفقة" }).click();
  await expect(ask.getByRole("alert")).toHaveText("ارفع إيصال الدفع.");
  await ask.locator("input[type=file]").setInputFiles({ name: "إيصال.png", mimeType: "image/png", buffer: PNG });
  await ask.getByLabel("هيدفع على").selectOption("2");
  await ask.getByLabel("مبلغ الدفعة 2").fill("5000");
  await ask.getByRole("button", { name: "سجّل الصفقة" }).click();
  await expect(ask.getByRole("alert")).toContainText("مجموع الدفعات");
  await ask.getByLabel("مبلغ الدفعة 1").fill("7000");
  await ask.getByRole("button", { name: "سجّل الصفقة" }).click();
  await expect(cardIn(seller, "صفقة رابحة")).toContainText("12,000");

  // The onboarding team sees it. Two try to take it; the second one hears why not.
  const clerk = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const late = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await open(clerk, "onboarding", "/pipeline/onboarding");
  // Cut off from live updates, so it still shows what was true a moment ago. The other one follows along.
  await late.route("**/api/live?*", (route) => route.abort());
  await open(late, "relationship.manager", "/pipeline/onboarding");
  const watcher = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await open(watcher, "gm", "/pipeline/onboarding");
  await expect(cardIn(watcher, "بانتظار الاستلام")).toBeVisible();
  await cardIn(clerk, "بانتظار الاستلام").getByRole("button", { name: "استلام" }).click();
  await expect(cardIn(clerk, "قيد التجهيز")).toContainText("محمود شاهين");
  await expect(cardIn(watcher, "قيد التجهيز")).toContainText("محمود شاهين");
  await cardIn(late, "بانتظار الاستلام").getByRole("button", { name: "استلام" }).click();
  await expect(late.locator(".toast:not([inert])")).toContainText("زميلك سبقك واستلمه");

  // BR-04 stops it, and shows what is missing.
  await drag(clerk, cardIn(clerk, "قيد التجهيز"), lane(clerk, "اكتمل"));
  await expect(clerk.locator(".toast:not([inert])")).toContainText("لسه ناقص 5 متطلبات");
  const drawer = clerk.getByRole("dialog");
  await expect(drawer.getByRole("button", { name: "التجهيز اكتمل" })).toBeDisabled();
  for (const box of await drawer.getByRole("checkbox").all()) {
    await box.click();
    await expect(box).toHaveAttribute("aria-checked", "true");
    await expect(box).toBeEnabled();
  }
  await drawer.getByRole("button", { name: "التجهيز اكتمل" }).click();
  await expect(cardIn(clerk, "اكتمل")).toBeAttached();

  await seller.goto("/customers?q=01288880001");
  await seller.locator("tbody tr").first().locator("td").nth(2).click();
  await seller.getByRole("link", { name: "الملف الكامل" }).click();
  await expect(seller.getByText("محتاج مسؤول تشغيل يستلمه.")).toBeVisible();
  await seller.getByRole("tab", { name: "القصة الكاملة" }).click();
  for (const line of ["عميل جديد وصل من الموقع", "رجّع الصفقة للمتابعة", "كسب الصفقة", "خلّص التجهيز"]) {
    await expect(seller.getByText(line).first()).toBeVisible();
  }
});
