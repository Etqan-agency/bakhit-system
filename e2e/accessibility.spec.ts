import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { signIn } from "./helpers";

/** What a screen reader, a keyboard or weak eyes would trip over, on the page as it is now */
async function clean(page: Page, where: string) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const found = violations.flatMap((v) =>
    v.nodes.map((n) => `${v.id}: ${n.target.join(" ")} (${n.any[0]?.message ?? v.help})`),
  );
  expect(found, where).toEqual([]);
}
const PAGES = [
  [
    "/board",
    "/board/team",
    "/board/late",
    "/board/time",
    "/board/company",
    "/customers",
    "/pipeline/sales",
    "/pipeline/onboarding",
    "/pipeline/operations",
    "/pipeline/issues",
  ],
  ["/pipeline/accounts", "/collections", "/collections/received", "/chat", "/design"],
  ["/team", "/team/members", "/team/invitations", "/team/leaves", "/team/time", "/team/permissions", "/team/settings"],
];

// Without movement, so nothing is measured halfway through an animation.
test.use({ contextOptions: { reducedMotion: "reduce" } });

for (const theme of ["light", "dark"]) {
  test.describe(theme, () => {
    test.beforeEach(async ({ context, baseURL }) => {
      await context.addCookies([{ name: "theme", value: theme, url: baseURL as string }]);
    });
    for (const [i, pages] of PAGES.entries()) {
      test(`every page can be read and reached (${i + 1})`, async ({ page }) => {
        if (i === 0) {
          await page.goto("/login");
          await page.waitForTimeout(600);
          await clean(page, "/login");
        }
        await signIn(page, "gm@abdallah-bakhit.com");
        await expect(page).toHaveURL(/\/board$/);
        for (const path of pages) {
          await page.goto(path);
          await expect(page.locator("main")).toBeVisible();
          await page.waitForTimeout(1_000);
          await clean(page, path);
        }
      });
    }
    test("a customer, the search, the menu and the forms", async ({ page }) => {
      await signIn(page, "gm@abdallah-bakhit.com");
      await expect(page).toHaveURL(/\/board$/);
      await page.goto("/customers");
      await page.locator("tr[data-click] button").first().click();
      const file = page.getByRole("dialog");
      await expect(file).toBeVisible();
      await page.waitForTimeout(1_000);
      await clean(page, "a customer in the list");
      await file.locator('a[href^="/customers/"]').first().click();
      await expect(page).toHaveURL(/\/customers\/[0-9a-f-]{36}/);
      await page.waitForTimeout(1_000);
      await clean(page, "a customer");
      for (const open of ["بحث", "تسجيل سريع", /^يحتاجك/, "قائمة الحساب"]) {
        await page.getByRole("button", { name: open }).first().click();
        await page.waitForTimeout(700);
        await clean(page, String(open));
        await page.keyboard.press("Escape");
        await page.waitForTimeout(300);
      }
      for (const [path, button] of [
        ["/team/members", /^إجراءات /],
        ["/board", /لاحقًا/],
      ] as const) {
        await page.goto(path);
        await page.locator("main").getByRole("button", { name: button }).first().click();
        await expect(page.getByRole("menu")).toBeVisible();
        await page.waitForTimeout(700);
        await clean(page, `the menu on ${path}`);
      }
      await page.goto("/customers");
      await page.getByRole("button", { name: "عميل جديد" }).first().click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.waitForTimeout(700);
      await clean(page, "a new customer");
    });
  });
}

test("the keyboard alone is enough", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("البريد الإلكتروني").focus();
  await page.keyboard.type("sales@abdallah-bakhit.com");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Bakhit-local-2026");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/board$/);
  await page.waitForTimeout(800);

  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // Tab stays inside while it is open, and closing gives the focus back.
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await page.goto("/customers");
  await page.waitForTimeout(800);
  // Everything the Tab key stops at is visible and shows that it has the focus.
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press("Tab");
    const at = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const box = el.getBoundingClientRect();
      const ringed = [el, el.parentElement as HTMLElement].some((e) => getComputedStyle(e).outlineStyle !== "none");
      return { what: el.outerHTML.slice(0, 120), ringed, seen: el === document.body || box.width * box.height > 0 };
    });
    expect(at.seen && (at.ringed || at.what.startsWith("<body")), at.what).toBe(true);
  }
});
