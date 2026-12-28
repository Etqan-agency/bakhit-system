import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

/** The morning of a department manager, from the summary to an employee's board. */
test("a manager's morning", async ({ page, browser }) => {
  await signIn(page, "operations.manager@abdallah-bakhit.com");
  await expect(page).toHaveURL(/\/board$/);

  // Hidden, the summary stays away for the day.
  await expect(page.getByRole("heading", { name: /ملخص يومك/ })).toBeVisible();
  await page.getByRole("button", { name: "اخفيه لبكرة" }).click();
  await expect(page.getByRole("heading", { name: /ملخص يومك/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: /يا عمرو/ })).toBeVisible();

  // Somebody is on leave from today, so nothing is handed to them.
  await page.goto("/team/leaves");
  await page.getByRole("button", { name: "إجازة جديدة" }).click();
  await page.getByLabel("الموظف").selectOption({ label: "يارا الطحان" });
  await page.getByLabel("البديل").selectOption({ label: "مصطفى النجار" });
  await page.getByRole("button", { name: "سجّل الإجازة" }).click();
  await expect(page.getByRole("row", { name: /يارا الطحان/ })).toContainText("دلوقتي");

  // The first thing of the day is whoever has nobody.
  await page.goto("/board");
  const now = page.getByRole("region", { name: "الآن" });
  const first = await now.getByRole("heading").innerText();
  await now.getByRole("button", { name: "غير مفيدة" }).click();
  await expect(now.getByRole("heading", { name: first, exact: true })).toHaveCount(0);
  await expect(now.getByRole("heading")).toBeVisible();
  await page.goto("/board/team");
  const unowned = page.getByRole("listitem").filter({ hasText: "بلا أخصائي" });
  await unowned.getByRole("button", { name: "وزّعهم" }).click();
  const share = page.getByRole("dialog");
  await expect(share.getByText("مصطفى النجار").first()).toBeVisible();
  await share.getByRole("button", { name: /^وزّع/ }).click();
  await expect(page.getByText(/^اتوزّع/)).toBeVisible();
  await expect(unowned).toHaveCount(0);

  // The colleague on leave is under "away", the other one gets a nudge and has their board opened.
  await page.getByRole("tab", { name: /في إجازة/ }).click();
  await expect(page.getByRole("article", { name: "يارا الطحان" })).toBeVisible();
  await page.getByRole("tab", { name: /الكل/ }).click();
  const mate = page.getByRole("article", { name: "مصطفى النجار" });
  await mate.getByRole("button", { name: "نكزة" }).click();
  await page.getByLabel("كلمة معاها (اختياري)").fill("محتاج مساعدة؟");
  await page.getByRole("button", { name: "ابعت", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await mate.getByRole("link", { name: "افتح لوحته" }).click();
  await expect(page.getByText("دي لوحة مصطفى النجار")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: /يا مصطفى/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "غير مفيدة" })).toBeDisabled();

  // What the substitute sees: the nudge, and the colleague's work with the name on it.
  const substitute = await (await browser.newContext()).newPage();
  await signIn(substitute, "technical@abdallah-bakhit.com");
  await expect(substitute).toHaveURL(/\/board$/);
  await expect(substitute.getByText("محتاج مساعدة؟").first()).toBeVisible();
  await expect(substitute.getByText(/إنت بديل يارا الطحان/).first()).toBeVisible();
  // Their own urgent things come first, so the colleague's may be further down. The work is the first list.
  await substitute.getByRole("button", { name: "اعرض كمان" }).first().click();
  await expect(substitute.getByText("بدل يارا الطحان").first()).toBeVisible();
});

test("the general manager keeps the lists and the people", async ({ page }) => {
  await signIn(page, "gm@abdallah-bakhit.com");
  await expect(page).toHaveURL(/\/board$/);
  await page.goto("/team/settings");
  const reasons = page.getByRole("region", { name: "أسباب الخسارة" });
  await reasons.getByLabel("إضافة في أسباب الخسارة").fill("نقل نشاطه");
  await reasons.getByRole("button", { name: "ضيف" }).click();
  const added = reasons.getByRole("listitem").filter({ hasText: "نقل نشاطه" });
  await expect(added).toBeVisible();
  // Chosen in a window that is open while it is switched off: it stays chosen, and is refused with its name.
  const board = await page.context().newPage();
  await board.goto("/pipeline/sales");
  await board
    .getByRole("region", { name: "متابعة", exact: true })
    .getByRole("button", { name: /^خطوات/ })
    .first()
    .click();
  await board.getByRole("menuitem", { name: "صفقة خاسرة" }).click();
  const why = board.getByRole("dialog");
  await why.getByRole("combobox").selectOption({ label: "نقل نشاطه" });
  await added.getByRole("switch").click();
  await expect(added.getByRole("switch")).not.toBeChecked();
  await expect(why.getByRole("combobox").locator("option:checked")).toHaveText("مش متاح: نقل نشاطه");
  await why.getByRole("button", { name: "اقفل الصفقة" }).click();
  await expect(board.getByText("سبب «نقل نشاطه» اتوقف")).toBeVisible();
  await board.close();

  await page.goto("/team/permissions");
  await expect(page.getByText("وقّف «نقل نشاطه» في أسباب الخسارة")).toBeVisible();

  // Somebody who still has customers is not switched off.
  await page.goto("/team/members");
  await page.getByRole("button", { name: "إجراءات محمود شاهين" }).click();
  await page.getByRole("menuitem", { name: "وقّف الحساب" }).click();
  await page.getByRole("button", { name: "وقّف الحساب" }).click();
  await expect(page.getByText(/وزّع شغله الأول/)).toBeVisible();

  // The summary can be switched off for good from the account menu.
  await page.goto("/board");
  await expect(page.getByRole("heading", { name: /ملخص يومك/ })).toBeVisible();
  await page.getByRole("button", { name: "قائمة الحساب" }).click();
  await page.getByRole("switch", { name: "ملخص الصباح" }).click();
  await expect(page.getByRole("heading", { name: /ملخص يومك/, includeHidden: true })).toHaveCount(0);
});
