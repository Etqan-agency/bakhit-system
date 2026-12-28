import { type Browser, expect, type Page, test } from "@playwright/test";
import { PNG, signIn } from "./helpers";

const open = async (browser: Browser, who: string): Promise<Page> => {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, `${who}@abdallah-bakhit.com`);
  await expect(page).toHaveURL(/\/board$/);
  return page;
};
const bell = (page: Page) => page.getByRole("button", { name: /^يحتاجك/ });
const toast = (page: Page) => page.locator(".toast:not([inert])");

test("two people talk in a customer's room and see each other's words at once", async ({ browser }) => {
  const [manager, operator] = await Promise.all([open(browser, "relationship.manager"), open(browser, "operations")]);
  await operator.goto("/chat");
  await operator.getByRole("link", { name: /ناقص بس|تمام، كلّمته/ }).click();
  await expect(operator).toHaveURL(/\/chat\/[0-9a-f-]{36}/);
  const address = operator.url();
  await manager.goto(address);
  await expect(manager.getByText("اتنشرت كلها")).toBeVisible();

  // Nobody reloads anything from here on.
  await manager.getByLabel("اكتب رسالة").fill("وصلت الصورة؟");
  await manager.getByLabel("اكتب رسالة").press("Enter");
  await expect(manager.getByLabel("اكتب رسالة")).toHaveValue("");
  await expect(operator.getByText("وصلت الصورة؟").last()).toBeVisible();

  await operator.locator("input[type=file]").setInputFiles({
    name: "الواجهة.png",
    mimeType: "image/png",
    buffer: PNG,
  });
  await operator.getByLabel("اكتب رسالة").fill("@را");
  await operator.getByRole("option", { name: "رانيا البدري" }).click();
  await operator.getByLabel("اكتب رسالة").pressSequentially("أهي");
  await operator.getByRole("button", { name: "ابعت", exact: true }).click();
  await expect(manager.getByRole("img", { name: "الواجهة.png" })).toBeVisible();
  await expect(manager.locator("b", { hasText: "@رانيا البدري" })).toBeVisible();

  // Away from the room, the mention rings.
  await manager.goto("/customers");
  await operator.getByLabel("اكتب رسالة").fill("@رانيا البدري نشرتها");
  await operator.getByLabel("اكتب رسالة").press("Enter");
  await expect(bell(manager)).toHaveAccessibleName(/\d/);
  await bell(manager).click();
  await manager.getByRole("link", { name: /يارا الطحان أشارلك: .*نشرتها/ }).click();
  await expect(manager).toHaveURL(address);
  await expect(manager.getByText("نشرتها").last()).toBeVisible();
});

test("live updates come back after the server refused them, and after the connection was gone", async ({ browser }) => {
  const [manager, operator] = await Promise.all([open(browser, "relationship.manager"), open(browser, "operations")]);
  await operator.goto("/chat");
  await operator.getByRole("link", { name: "عيادة بيطري أليف" }).first().click();
  await expect(operator).toHaveURL(/\/chat\/[0-9a-f-]{36}/);
  let refused = 0;
  await manager.route("**/api/live?*", (route) =>
    refused++ < 2 ? route.fulfill({ status: 502, body: "Bad gateway" }) : route.continue(),
  );
  await manager.goto(operator.url());
  const say = async (words: string) => {
    await operator.getByLabel("اكتب رسالة").fill(words);
    await operator.getByLabel("اكتب رسالة").press("Enter");
    await expect(operator.getByLabel("اكتب رسالة")).toHaveValue("");
  };
  await say("السيرفر رجع؟");
  await expect(manager.getByText("السيرفر رجع؟").last()).toBeVisible({ timeout: 15_000 });
  expect(refused).toBeGreaterThan(2);

  await manager.getByLabel("اكتب رسالة").fill("كلام لسه ما اتبعتش");
  // As during an update of the system: the hint arrives, and then nobody answers. The page and the words stay.
  let missed = 0;
  await manager.route(/\/chat\/[^/]+$/, (route) =>
    missed++ ? (missed < 3 ? route.fulfill({ status: 502, body: "Bad gateway" }) : route.continue()) : route.abort(),
  );
  await say("السيستم بيتحدّث؟");
  await expect(manager.getByText("السيستم بيتحدّث؟").last()).toBeVisible({ timeout: 15_000 });
  expect(missed).toBeGreaterThan(2);
  await expect(manager.getByLabel("اكتب رسالة")).toHaveValue("كلام لسه ما اتبعتش");

  await manager.context().setOffline(true);
  await say("النت رجع؟");
  await manager.waitForTimeout(3_000);
  await expect(manager.getByLabel("اكتب رسالة")).toHaveValue("كلام لسه ما اتبعتش");
  await manager.context().setOffline(false);
  await expect(manager.getByText("النت رجع؟").last()).toBeVisible({ timeout: 15_000 });
  await expect(manager.getByLabel("اكتب رسالة")).toHaveValue("كلام لسه ما اتبعتش");
});

test("a message that did not go through comes back on a line of its own, and nothing lies over it", async ({
  browser,
}) => {
  const page = await open(browser, "operations");
  await page.goto("/chat");
  await page.getByRole("link", { name: "مجوهرات الماسة" }).first().click();
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}/);
  let ahead = 0;
  page.on("request", (r) => {
    if (r.headers()["next-router-prefetch"]) ahead++;
  });
  const write = page.getByLabel("اكتب رسالة");
  await page.context().setOffline(true);
  await write.fill("الأولى");
  await write.press("Enter");
  await expect(toast(page)).toContainText("مفيش اتصال");
  await write.pressSequentially("التانية");
  await expect(write).toHaveValue("الأولى\nالتانية");
  const [over, field] = [await toast(page).boundingBox(), await page.locator("[data-composer]").boundingBox()];
  if (!over || !field) throw new Error("Both are on the screen.");
  expect(over.y + over.height).toBeLessThan(field.y);
  await page.context().setOffline(false);
  await write.press("Enter");
  await expect(page.locator('[id^="m-"]').last()).toContainText("التانية");
  await expect(write).toHaveValue("");
  // The page loaded again after it was sent, and asked for nothing else.
  await page.waitForTimeout(1_500);
  expect(ahead).toBe(0);
});

test("a note reaches the employee live, and the answer comes back", async ({ browser }) => {
  const [boss, employee] = await Promise.all([open(browser, "operations.manager"), open(browser, "operations")]);
  // A customer of theirs, from the note of the demo
  await employee.goto("/board");
  const demo = employee.locator("[data-important]", { hasText: "راجعي مواعيد العمل" });
  await demo.getByRole("link").click();
  await expect(employee).toHaveURL(/\/customers\//);
  const file = employee.url();
  await employee.goto("/board");
  await boss.goto(file);
  await boss.getByRole("button", { name: "ملاحظة لموظف" }).click();
  await boss.getByLabel("لمين").selectOption({ label: "يارا الطحان" });
  await boss.getByLabel("نوعها").selectOption({ label: "سؤال" });
  await boss.getByLabel("الملاحظة").fill("الصور خلصت؟");
  await boss.getByRole("button", { name: "ابعت", exact: true }).click();
  await expect(toast(boss)).toContainText("وصلت للوحته");

  const note = employee.locator("[data-important]", { hasText: "الصور خلصت؟" });
  await expect(note).toBeVisible();
  await expect(note.getByRole("button", { name: "تم", exact: true })).toHaveCount(0);
  await note.getByRole("button", { name: "رد" }).click();
  await employee.getByRole("textbox", { name: "الرد" }).fill("أيوه، امبارح");
  await employee.getByRole("button", { name: "ابعت الرد" }).click();
  await expect(note).toHaveCount(0);
  await expect(boss.getByText("↩ أيوه، امبارح")).toBeVisible();

  // "Do not disturb" keeps the list and quiets the number.
  await expect(bell(boss)).toHaveAccessibleName(/\d/);
  await boss.getByRole("button", { name: "قائمة الحساب" }).click();
  await boss.getByRole("radio", { name: "لا تزعج" }).click();
  await expect(boss.getByRole("radio", { name: "لا تزعج" })).toBeChecked();
  await boss.keyboard.press("Escape");
  await bell(boss).click();
  await expect(boss.getByText("الرقم بيعدّ المهم بس")).toBeVisible();
  await expect(boss.getByRole("link", { name: /رد على «الصور خلصت؟»/ })).toBeVisible();
});

test("N writes a line about a customer from any page, and later means later", async ({ browser }) => {
  const page = await open(browser, "sales2");
  await page.goto("/customers");
  const name = (await page.locator("tbody strong").first().textContent())?.trim() as string;
  await page.keyboard.press("n");
  const dialog = page.getByRole("dialog", { name: "تسجيل سريع" });
  await dialog.getByPlaceholder("اكتب اسم العميل أو رقمه").fill(name);
  await dialog.getByRole("option", { name }).click();
  // The letter is a letter while writing.
  await dialog.getByLabel("حصل إيه؟").pressSequentially("n كلّمته وهيرد الأحد");
  await dialog.getByRole("button", { name: "سجّل", exact: true }).click();
  await expect(toast(page)).toContainText("التواصل اتسجّل");
  await expect(dialog).toHaveCount(0);
  await page.locator("tbody strong").first().click();
  await expect(page.getByText("n كلّمته وهيرد الأحد")).toBeVisible();

  await page.goto("/board");
  const holiday = page.locator("[data-important]", { hasText: "إجازة رأس السنة" });
  await holiday.getByRole("button", { name: /^لاحقًا/ }).click();
  await page.getByRole("menuitem", { name: "بكرة الصبح" }).click();
  await expect(holiday).toHaveCount(0);
  await page.goto("/chat");
  await page.getByRole("link", { name: /إعلانات الإدارة/ }).click();
  await page.getByRole("button", { name: "اطّلعت" }).click();
  await expect(page.getByRole("button", { name: "اطّلعت" })).toHaveCount(0);
  await expect(page.getByLabel("اكتب إعلان لكل الشركة")).toHaveCount(0);
});
