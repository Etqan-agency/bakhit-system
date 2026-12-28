import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { linkFromEmail, signIn } from "./helpers";

/** A new password is first looked up in a list of leaked ones on the internet, which sometimes takes its time. */
const LEAKS = { timeout: 20_000 };

test("from a new account to the first day at work", async ({ page, browser }) => {
  const name = "نورهان التجربة";
  const email = `norhan-${randomUUID().slice(0, 8)}@abdallah-bakhit.com`;
  const password = `Safe-${randomUUID()}`;

  await page.goto("/login");
  await page.getByRole("button", { name: "حساب موظف جديد" }).click();
  await page.getByLabel("الاسم بالكامل").fill(name);
  await page.getByLabel("البريد الإلكتروني").fill(email);
  await page.getByLabel("كلمة المرور", { exact: true }).fill("password123");
  await page.getByRole("button", { name: "إنشاء الحساب" }).click();
  await expect(page.locator(".form-error")).toContainText("تسريبات", LEAKS);

  await page.getByLabel("كلمة المرور", { exact: true }).fill(password);
  await page.getByRole("button", { name: "إنشاء الحساب" }).click();
  await expect(page.getByRole("heading", { name: "شوف بريدك" })).toBeVisible(LEAKS);

  await page.goto(await linkFromEmail(email));
  await expect(page).toHaveURL(/\/pending$/);
  await page.goto("/board");
  await expect(page, "nothing opens before approval").toHaveURL(/\/pending$/);

  const manager = await (await browser.newContext()).newPage();
  await signIn(manager, "operations.manager@abdallah-bakhit.com");
  await expect(manager).toHaveURL(/\/board$/);
  await manager.goto("/team/members");
  await manager.locator(".stat-row", { hasText: email }).getByRole("button", { name: "موافقة" }).click();
  const dialog = manager.getByRole("dialog");
  await dialog.locator(".checks label", { hasText: "التشغيل" }).click();
  await dialog.getByRole("button", { name: "موافقة" }).click();
  await expect(manager.getByRole("cell", { name }).first()).toBeVisible();

  await page.getByRole("button", { name: "شوف الحالة" }).click();
  await expect(page).toHaveURL(/\/board$/);
  // The first day opens with the tour, and once skipped it never comes back by itself.
  const tour = page.getByRole("dialog", { name: "أهلًا بيك" });
  await expect(tour).toBeVisible();
  await tour.getByRole("button", { name: "اللي بعده" }).click();
  await page.getByRole("button", { name: "تخطّي" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: /يا نورهان/ })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: /يا نورهان/ })).toBeVisible();
  await page.waitForTimeout(1_800);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("an invited employee is in without an approval", async ({ page, browser }) => {
  const name = `guest-${randomUUID().slice(0, 8)}`;
  const email = `${name}@abdallah-bakhit.com`;
  const manager = await (await browser.newContext()).newPage();
  await signIn(manager, "relationship.manager@abdallah-bakhit.com");
  await expect(manager).toHaveURL(/\/board$/);
  await manager.goto("/team/invitations");
  await manager.getByRole("button", { name: "دعوة موظف" }).click();
  const dialog = manager.getByRole("dialog");
  await dialog.getByLabel("الاسم بالكامل").fill("سلمى الدعوة");
  await dialog.locator(".checks label", { hasText: "التجهيز" }).click();
  // An address outside the company is the general manager's to invite.
  await dialog.getByLabel("البريد الإلكتروني").fill(`${name}@example.com`);
  await dialog.getByRole("button", { name: "ابعت الدعوة" }).click();
  await expect(manager.locator(".toast:not([inert])")).toContainText("المدير العام بس يقدر يدعي صاحبه");
  await dialog.getByLabel("البريد الإلكتروني").fill(email);
  await dialog.getByRole("button", { name: "ابعت الدعوة" }).click();
  await expect(manager.getByRole("row", { name: /سلمى الدعوة/ })).toContainText("مستني يقبل");

  await page.goto(await linkFromEmail(email));
  await expect(page.getByLabel("البريد الإلكتروني")).toHaveValue(email);
  await expect(page.getByLabel("الاسم بالكامل")).toHaveValue("سلمى الدعوة");
  await page.getByLabel("كلمة المرور", { exact: true }).fill(`Safe-${randomUUID()}`);
  const invitedAt = new Date();
  await page.getByRole("button", { name: "إنشاء الحساب" }).click();
  await expect(page.getByRole("heading", { name: "شوف بريدك" })).toBeVisible(LEAKS);
  await page.goto(await linkFromEmail(email, invitedAt));
  await expect(page).toHaveURL(/\/board$/);
});

test("an employee sees only their own part of the system", async ({ page }) => {
  await signIn(page, "sales@abdallah-bakhit.com");
  await expect(page).toHaveURL(/\/board$/);
  await expect(page.getByRole("link", { name: "الفريق" })).toHaveCount(0);
  const closed = ["onboarding", "operations", "issues", "accounts"].map((page) => `/pipeline/${page}`);
  for (const path of ["/team/members", "/design", ...closed]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "مش لاقيين الصفحة دي" }), path).toBeVisible();
  }
});

test("a forgotten password is replaced through email", async ({ page }) => {
  const email = "accounts@abdallah-bakhit.com";
  const password = `New-${randomUUID()}`;
  await page.goto("/login");
  await page.getByRole("button", { name: "نسيت كلمة المرور؟" }).click();
  await page.getByLabel("البريد الإلكتروني").fill(email);
  await page.getByRole("button", { name: "ابعتلي لينك" }).click();
  await expect(page.getByRole("heading", { name: "شوف بريدك" })).toBeVisible(LEAKS);
  await page.goto(await linkFromEmail(email));
  await page.getByLabel("كلمة المرور الجديدة", { exact: true }).fill(password);
  await page.locator("button[type=submit]").click();
  await expect(page).toHaveURL(/\/login/, LEAKS);
  await signIn(page, email);
  await expect(page.locator(".form-error")).toContainText("مش صح");
  await signIn(page, email, password);
  await expect(page).toHaveURL(/\/board$/);
});

test("a rejected applicant cannot get in", async ({ page, browser }) => {
  const email = "ziad.mourad@example.com";
  await signIn(page, "gm@abdallah-bakhit.com");
  await expect(page).toHaveURL(/\/board$/);
  await page.goto("/team/members");
  await page.locator(".stat-row", { hasText: email }).getByRole("button", { name: "رفض" }).click();
  await page.getByRole("button", { name: "ارفض الطلب" }).click();
  await expect(page.locator(".stat-row", { hasText: email })).toHaveCount(0);
  const applicant = await (await browser.newContext()).newPage();
  await signIn(applicant, email);
  await expect(applicant.locator(".form-error")).toContainText("مش مفعّل");
});
