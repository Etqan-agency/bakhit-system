import AxeBuilder from "@axe-core/playwright";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { PNG, signIn } from "./helpers";

const open = async (browser: Browser, who: string): Promise<Page> => {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, `${who}@abdallah-bakhit.com`);
  await expect(page).toHaveURL(/\/board$/);
  return page;
};
const bubble = (page: Page, text: string) => page.locator('[id^="m-"]', { hasText: text });
const choose = async (page: Page, text: string, what: string) => {
  await bubble(page, text).hover();
  await bubble(page, text)
    .getByRole("button", { name: /^خطوات/ })
    .click();
  await page.getByRole("menuitem", { name: what }).click();
};

test("a message is put right and taken back, and the colleague sees it at once", async ({ browser }) => {
  const [author, reader] = await Promise.all([open(browser, "operations"), open(browser, "relationship.manager")]);
  await author.goto("/chat");
  await author.getByRole("link", { name: "عيادة بيطري أليف" }).first().click();
  await expect(author).toHaveURL(/\/chat\/[0-9a-f-]{36}/);
  await reader.goto(author.url());
  const write = author.getByLabel("اكتب رسالة");
  await write.fill("التسليم يوم الحد");
  await write.press("Enter");
  await expect(bubble(reader, "التسليم يوم الحد")).toBeVisible();
  await expect(bubble(reader, "التسليم يوم الحد").getByRole("button")).toHaveCount(0);

  // What is half written below stays while the other one is put right.
  await write.fill("لسه بكتب");
  await choose(author, "التسليم يوم الحد", "عدّل");
  const edit = author.getByLabel("عدّل الرسالة");
  await expect(edit).toBeFocused();
  await edit.press("Escape");
  await expect(edit).toHaveCount(0);
  await choose(author, "التسليم يوم الحد", "عدّل");
  await edit.fill("التسليم يوم الاتنين");
  // Not in the middle of a live update, where the page is briefly between two versions.
  await author.waitForTimeout(1_000);
  const seen = await new AxeBuilder({ page: author }).analyze();
  expect(seen.violations.flatMap((v) => v.nodes.map((x) => `${v.id}: ${x.html}`))).toEqual([]);
  await edit.press("Enter");
  await expect(edit).toHaveCount(0);
  await expect(write).toHaveValue("لسه بكتب");
  await expect(bubble(reader, "التسليم يوم الاتنين")).toContainText("اتعدّلت");
  await expect(bubble(reader, "التسليم يوم الحد")).toHaveCount(0);

  await write.fill("");
  await author.locator("input[type=file]").setInputFiles({ name: "غلط.png", mimeType: "image/png", buffer: PNG });
  await author.getByRole("button", { name: "ابعت", exact: true }).click();
  const picture = reader.getByRole("img", { name: "غلط.png" });
  await expect(picture).toBeVisible();
  const file = (await picture.getAttribute("src")) as string;
  const last = author.locator('[id^="m-"]').last();
  await last.hover();
  await last.getByRole("button", { name: /غلط\.png/ }).click();
  await author.getByRole("menuitem", { name: "امسح" }).click();
  const sure = author.getByRole("dialog", { name: "تمسح الرسالة؟" });
  await expect(sure).toContainText("من ملفات العميل كمان");
  await sure.getByRole("button", { name: "امسحها" }).click();
  await expect(sure).toHaveCount(0);
  await expect(author.locator('[id^="m-"]').last()).toContainText("مسحت الرسالة دي");
  await expect(picture).toHaveCount(0);
  await expect(reader.locator('[id^="m-"]').last()).toContainText("الرسالة دي اتمسحت");
  expect((await reader.request.get(file)).status()).toBe(404);
});

test("the general manager corrects an announcement and takes out what somebody wrote", async ({ browser }) => {
  const [gm, employee] = await Promise.all([open(browser, "gm"), open(browser, "sales")]);
  await gm.goto("/chat");
  await gm.getByRole("link", { name: /إعلانات الإدارة/ }).click();
  await gm.getByLabel("اكتب إعلان لكل الشركة").fill("اجتماع الساعة 10");
  await gm.getByRole("button", { name: "ابعت", exact: true }).click();
  await expect(bubble(gm, "اجتماع الساعة 10")).toBeVisible();
  await employee.goto(gm.url());
  const news = (page: Page) => page.locator("article", { hasText: "اجتماع الساعة" });
  await news(employee).getByRole("button", { name: "اطّلعت" }).click();
  await expect(news(employee).getByRole("button", { name: "اطّلعت" })).toHaveCount(0);

  await choose(gm, "اجتماع الساعة 10", "عدّل");
  await gm.getByLabel("عدّل الرسالة").fill("اجتماع الساعة 11");
  await gm.getByText("خلّي الكل يطّلع عليه تاني").click();
  await gm.getByRole("button", { name: "احفظ" }).click();
  await expect(news(employee)).toContainText("الساعة 11");
  await expect(news(employee).getByRole("button", { name: "اطّلعت" })).toBeVisible();

  await news(employee).getByRole("button", { name: "رد" }).click();
  // Esc takes an empty answer away, and leaves one with words in it.
  const answer = employee.getByLabel("اكتب ردك");
  await expect(answer).toBeFocused();
  await employee.keyboard.press("Escape");
  await expect(answer).toHaveCount(0);
  await expect(news(employee).getByRole("button", { name: "رد" })).toBeFocused();
  await employee.keyboard.press("Enter");
  await answer.fill("كلام مش هنا");
  await employee.keyboard.press("Escape");
  await expect(answer).toHaveValue("كلام مش هنا");
  await employee.getByLabel("اكتب ردك").press("Enter");
  await gm.getByRole("button", { name: "خطوات: كلام مش هنا" }).click();
  await expect(gm.getByRole("menuitem", { name: "عدّل" })).toHaveCount(0);
  await gm.getByRole("menuitem", { name: "امسح" }).click();
  await gm.getByRole("button", { name: "امسحها" }).click();
  await expect(news(employee)).toContainText("الإدارة مسحت الرسالة دي");
  await choose(gm, "اجتماع الساعة 11", "امسح");
  await gm.getByRole("button", { name: "امسحها" }).click();
  await expect(employee.getByText("الإعلان ده اتمسح").last()).toBeVisible();
});
