import AxeBuilder from "@axe-core/playwright";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { totp } from "../tests/totp";
import { signIn } from "./helpers";

const PASSWORD = "Bakhit-local-2026";
// The rule about the managers would stop the manager of the other test.
test.describe.configure({ mode: "serial" });

const fresh = async (browser: Browser) =>
  (await browser.newContext({ reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"] })).newPage();
const clean = async (page: Page, where: string) => {
  await page.waitForTimeout(700);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.html}`)),
    where,
  ).toEqual([]);
};
const openSecurity = async (page: Page) => {
  await page.getByRole("button", { name: "قائمة الحساب" }).click();
  await page.getByRole("button", { name: "الأمان" }).click();
  await expect(page.getByRole("dialog", { name: "الأمان" })).toBeVisible();
};
/** From the password to the backup codes, on the page or in the dialog */
async function setUp(page: Page) {
  await page.getByLabel("كلمة مرورك", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "كمّل" }).click();
  await expect(page.getByRole("img", { name: "كود التصوير للتطبيق" })).toBeVisible();
  await clean(page, "the picture for the app");
  await page.getByText("مش قادر تصوّره؟").click();
  const secret = await page.locator("details code").innerText();
  await page.getByLabel("الكود اللي ظهر في التطبيق").fill("123");
  await page.getByRole("button", { name: "شغّل الدخول بخطوتين" }).click();
  await expect(page.locator(".form-error")).toContainText("6 أرقام");
  await page.getByLabel("الكود اللي ظهر في التطبيق").fill(totp(secret));
  await page.getByRole("button", { name: "شغّل الدخول بخطوتين" }).click();
  const codes = page.getByRole("list", { name: "الأكواد الاحتياطية" }).getByRole("listitem");
  await expect(codes).toHaveCount(10);
  await clean(page, "the backup codes");
  return { secret, codes: await codes.allInnerTexts() };
}

test("an employee turns it on, signs in with it, and gets help after losing the phone", async ({ browser }) => {
  const page = await fresh(browser);
  await signIn(page, "viewer@abdallah-bakhit.com");
  await expect(page).toHaveURL(/\/board$/);
  await openSecurity(page);
  await clean(page, "الأمان");
  await page.getByRole("button", { name: "شغّله" }).click();
  const { secret, codes } = await setUp(page);
  await page.getByRole("button", { name: "انسخها" }).click();
  await expect(page.getByText("الأكواد اتنسخت")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(codes.join("\n"));
  await page.getByRole("button", { name: "حفظتها" }).click();
  await expect(page.getByRole("dialog")).toContainText("فاضل 10 أكواد احتياطية");

  const other = await fresh(browser);
  await signIn(other, "viewer@abdallah-bakhit.com");
  await expect(other.getByRole("heading", { name: "الخطوة التانية" })).toBeVisible();
  await clean(other, "the second step");
  await other.getByLabel("الكود", { exact: true }).fill("abc");
  await other.getByRole("button", { name: "دخول", exact: true }).click();
  await expect(other.locator(".form-error")).toContainText("6 أرقام");
  await other.getByLabel("الكود", { exact: true }).fill("000000");
  await other.getByRole("button", { name: "دخول", exact: true }).click();
  await expect(other.locator(".form-error")).toContainText("مش صح");
  // As an Arabic keyboard types it
  const arabic = totp(secret).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)] as string);
  await other.getByLabel("الكود", { exact: true }).fill(arabic);
  await other.getByRole("button", { name: "دخول", exact: true }).click();
  await expect(other).toHaveURL(/\/board$/);

  const third = await fresh(browser);
  await signIn(third, "viewer@abdallah-bakhit.com");
  await third.getByLabel("الكود", { exact: true }).fill(codes[0] as string);
  await third.getByRole("button", { name: "دخول", exact: true }).click();
  await expect(third).toHaveURL(/\/board$/);
  await openSecurity(third);
  await expect(third.getByRole("dialog")).toContainText("فاضل 9 أكواد احتياطية");
  await third.getByRole("button", { name: "اقفله عليها" }).click();
  await expect(third.getByRole("dialog")).toContainText("على الجهاز ده بس");
  await other.reload();
  await expect(other).toHaveURL(/\/login/);

  await third.getByRole("button", { name: "أكواد جديدة" }).click();
  await third.getByLabel("كلمة مرورك", { exact: true }).fill(PASSWORD);
  await third.getByRole("button", { name: "اعمل أكواد جديدة" }).click();
  await expect(third.getByRole("list", { name: "الأكواد الاحتياطية" }).getByRole("listitem")).toHaveCount(10);
  await third.getByRole("button", { name: "حفظتها" }).click();

  const gm = await fresh(browser);
  await signIn(gm, "gm@abdallah-bakhit.com");
  await expect(gm).toHaveURL(/\/board$/);
  await gm.goto("/team/members");
  const row = gm.getByRole("row").filter({ has: gm.getByRole("img", { name: "بيدخل بخطوتين" }) });
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: /^إجراءات/ }).click();
  await gm.getByRole("menuitem", { name: "صفّر الدخول بخطوتين" }).click();
  await gm.getByRole("button", { name: "صفّره" }).click();
  await expect(gm.getByRole("dialog")).toHaveCount(0);
  await expect(row).toHaveCount(0);
  await third.reload();
  await expect(third).toHaveURL(/\/login/);
  await signIn(third, "viewer@abdallah-bakhit.com");
  await expect(third).toHaveURL(/\/board$/);
  await expect(third.getByText("صفّر الدخول بخطوتين لحسابك").first()).toBeVisible();
});

test("BR-28: once it is compulsory, a manager gets nowhere before setting it up", async ({ browser }) => {
  const gm = await fresh(browser);
  await signIn(gm, "gm@abdallah-bakhit.com");
  await expect(gm).toHaveURL(/\/board$/);
  await gm.goto("/team/settings");
  const rule = gm.getByRole("group", { name: "الدخول بخطوتين إجباري على" });
  await rule.getByRole("button", { name: "المديرين" }).click();
  const sure = gm.getByRole("dialog", { name: "تخلّيه إجباري؟" });
  await clean(gm, "تخلّيه إجباري؟");
  await sure.getByRole("button", { name: "إلغاء" }).click();
  await expect(sure).toHaveCount(0);
  await expect(rule.getByRole("button", { name: "اختياري" })).toHaveAttribute("aria-pressed", "true");
  await rule.getByRole("button", { name: "المديرين" }).click();
  await sure.getByRole("button", { name: "خلّيه إجباري" }).click();
  // Whoever asks for it is a manager too.
  await expect(gm).toHaveURL(/\/secure$/);
  await clean(gm, "/secure");
  expect((await gm.request.get("/api/customers/export")).status()).toBe(401);
  await gm.goto("/customers");
  await expect(gm).toHaveURL(/\/secure$/);

  const employee = await fresh(browser);
  await signIn(employee, "sales@abdallah-bakhit.com");
  await expect(employee).toHaveURL(/\/board$/);

  await setUp(gm);
  await gm.getByRole("button", { name: "حفظتها" }).click();
  await expect(gm).toHaveURL(/\/board$/);

  const manager = await fresh(browser);
  await signIn(manager, "sales.manager@abdallah-bakhit.com");
  await expect(manager).toHaveURL(/\/secure$/);
  await manager.getByRole("button", { name: "خروج" }).click();
  await expect(manager).toHaveURL(/\/login/);

  await gm.goto("/team/settings");
  await rule.getByRole("button", { name: "اختياري" }).click();
  await expect(rule.getByRole("button", { name: "اختياري" })).toHaveAttribute("aria-pressed", "true");
  await openSecurity(gm);
  await gm.getByRole("button", { name: "وقّفه" }).click();
  await gm.getByLabel("كلمة مرورك", { exact: true }).fill(PASSWORD);
  await gm.getByRole("button", { name: "وقّفه" }).click();
  await expect(gm.getByRole("button", { name: "شغّله" })).toBeVisible();
});
