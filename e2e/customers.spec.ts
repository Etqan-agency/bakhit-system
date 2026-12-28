import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import ExcelJS from "exceljs";
import { signIn } from "./helpers";

test("a manager finds, filters, assigns and exports", async ({ page }) => {
  await signIn(page, "sales.manager@abdallah-bakhit.com");
  await expect(page).toHaveURL(/\/board$/);
  await page.goto("/customers");
  await page.getByRole("button", { name: /^المبيعات/ }).click();
  await page.getByRole("button", { name: "بلا مسؤول", exact: true }).click();
  await expect(page).toHaveURL(/stage=sales&unowned=1/);
  const rows = page.locator("tbody tr");
  await expect(rows).toHaveCount(2);

  await page.getByRole("button", { name: "احفظ العرض ده" }).click();
  await page.getByLabel("اسم العرض").fill("محتاجين مندوب");
  await page.getByRole("button", { name: "احفظ", exact: true }).click();
  await expect(page.getByRole("button", { name: "محتاجين مندوب", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Excel" }).click(),
  ]);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load((await readFile(await download.path())).buffer as ArrayBuffer);
  const sheet = book.worksheets[0];
  expect(sheet?.rowCount).toBe(3);
  expect(sheet?.getCell("A1").value).toBe("العميل");
  expect(sheet?.getCell("C2").value).toBe("المبيعات");

  await page.getByRole("checkbox", { name: "اختار كل اللي في الصفحة" }).check();
  await page.getByText("اخترت عميلين").locator("..").getByRole("button", { name: "إسناد" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").selectOption({ label: "ندى الجمال" });
  await dialog.getByRole("button", { name: "إسناد" }).click();
  await expect(page.getByText("مفيش عملاء بالمواصفات دي")).toBeVisible();

  await page.getByRole("button", { name: "شيل الفلاتر" }).click();
  await page.getByRole("button", { name: "محتاجين مندوب", exact: true }).click();
  await expect(page).toHaveURL(/stage=sales&unowned=1/);
});

test("from the first call to a complete file", async ({ page, browser }) => {
  await signIn(page, "sales@abdallah-bakhit.com");
  await expect(page).toHaveURL(/\/board$/);
  await page.goto("/customers");
  await page.getByRole("button", { name: "عميل جديد" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("اسم العميل أو النشاط").fill("مكتبة الأُفق الجديد");
  await dialog.getByLabel("جهة الاتصال").fill("سلوى عادل");
  await dialog.getByLabel("الموبايل").fill("0100");
  // Nobody is counted as coming from the website because the question was skipped.
  await expect(dialog.getByRole("combobox", { name: "جه منين" })).toHaveValue("");
  await dialog.getByRole("combobox", { name: "جه منين" }).selectOption("ترشيح");
  await dialog.getByRole("button", { name: "ضيف العميل" }).click();
  await expect(page.getByRole("status")).toContainText("رقم الموبايل مش مظبوط");
  await dialog.getByLabel("الموبايل").fill("٠١٠٩٨٧٦٥٤٣٢");
  await dialog.getByRole("button", { name: "ضيف العميل" }).click();
  await expect(page.getByRole("heading", { name: "مكتبة الأُفق الجديد" })).toBeVisible();
  await expect(page.getByText("كلّمه لأول مرة وسجّل التواصل.")).toBeVisible();
  const address = page.url();

  await page.getByRole("button", { name: "سجّل تحديث" }).click();
  await dialog.getByLabel("تفاصيل التحديث").fill("ردت وطلبت عرض سعر");
  await dialog.getByRole("button", { name: "سجّل", exact: true }).click();
  await expect(page.getByText("ردت وطلبت عرض سعر")).toBeVisible();
  await expect(page.getByText("كمّل المتابعة لحد ما ياخد قراره.")).toBeVisible();

  await expect(page.getByText("بيانات الفروع")).toBeVisible();
  await page.getByRole("switch", { name: "توثيق وإثبات ملكية" }).click();
  await page.getByRole("tab", { name: /الفروع/ }).click();
  await page.getByRole("button", { name: "فرع جديد" }).click();
  await dialog.getByLabel("اسم الفرع").fill("فرع المعادي");
  await dialog.getByRole("button", { name: "احفظ" }).click();
  await expect(page.getByText("فرع المعادي")).toBeVisible();
  await page.getByRole("tab", { name: /نظرة عامة/ }).click();
  await expect(page.getByText("عشان يكتمل ملف العميل")).toHaveCount(0);

  await page.getByRole("tab", { name: /الملفات/ }).click();
  const input = page.locator("input[type=file]");
  await input.setInputFiles({ name: "خطر.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg/>") });
  await expect(page.getByRole("status")).toContainText("النوع ده مش مدعوم");
  await input.setInputFiles({ name: "عقد.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 test") });
  const file = page.getByRole("link", { name: /عقد\.pdf/ });
  await expect(file).toBeVisible();
  const href = (await file.getAttribute("href")) as string;
  const opened = await page.request.get(href);
  expect([opened.status(), await opened.text()]).toEqual([200, "%PDF-1.4 test"]);

  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("01098765432");
  await expect(page.getByRole("option", { name: /مكتبة الأُفق الجديد/ })).toBeVisible();
  await page.keyboard.press("Escape");

  const colleague = await (await browser.newContext()).newPage();
  await signIn(colleague, "sales2@abdallah-bakhit.com");
  await expect(colleague).toHaveURL(/\/board$/);
  expect((await colleague.request.get(href)).status()).toBe(404);
  await colleague.goto(address);
  await expect(colleague.getByRole("heading", { name: "مش لاقيين الصفحة دي" })).toBeVisible();

  const manager = await (await browser.newContext()).newPage();
  await signIn(manager, "gm@abdallah-bakhit.com");
  await expect(manager).toHaveURL(/\/board$/);
  await manager.goto(address);
  await manager.getByRole("button", { name: "ملاحظة لموظف" }).click();
  await manager.getByLabel("الملاحظة").fill("ابعتلها العرض النهارده");
  await manager.getByRole("button", { name: "ابعت", exact: true }).click();
  await expect(manager.getByRole("status")).toContainText("وصلت للوحته");
  await page.goto("/board");
  await expect(page.getByText("ابعتلها العرض النهارده")).toBeVisible();
  await page
    .locator("[data-important]", { hasText: "ابعتلها العرض النهارده" })
    .getByRole("button", { name: "تم", exact: true })
    .click();
  await expect(page.getByText("ابعتلها العرض النهارده")).toHaveCount(0);
});
