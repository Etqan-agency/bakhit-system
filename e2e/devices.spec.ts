import AxeBuilder from "@axe-core/playwright";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { signIn } from "./helpers";

const clean = async (page: Page, where: string) => {
  await page.waitForTimeout(700);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.html}`)),
    where,
  ).toEqual([]);
};

/** A test browser keeps nothing, so Chrome refuses it an address at its real service. Everything else is real. */
const pretend = (context: BrowserContext) =>
  context.addInitScript(() => {
    let mine: unknown = null;
    PushManager.prototype.getSubscription = async () => mine as PushSubscription;
    PushManager.prototype.subscribe = async (options) => {
      const applicationServerKey = (options as { applicationServerKey: Uint8Array }).applicationServerKey.buffer;
      const endpoint = `https://fcm.googleapis.com/fcm/send/e2e-${crypto.randomUUID()}`;
      const keys = { p256dh: "B".repeat(87), auth: "A".repeat(22) };
      mine = {
        endpoint,
        options: { applicationServerKey },
        toJSON: () => ({ endpoint, keys }),
        unsubscribe: async () => {
          mine = null;
          return true;
        },
      };
      return mine as PushSubscription;
    };
  });

test("an employee turns notifications on, gets one, and a tap leads to it", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  await context.grantPermissions(["notifications"], { origin: baseURL });
  await pretend(context);
  const page = await context.newPage();
  await signIn(page, "onboarding@abdallah-bakhit.com");
  await expect(page).toHaveURL(/\/board$/);

  await page
    .getByRole("button", { name: /^يحتاجك/ })
    .first()
    .click();
  await page.getByRole("button", { name: "وصّلها على الجهاز ده" }).click();
  const dialog = page.getByRole("dialog", { name: "الإشعارات والسيستم مقفول" });
  await clean(page, "off");
  await dialog.getByRole("button", { name: "شغّلها" }).click();
  await expect(dialog).toContainText("شغالة");
  const late = dialog.getByRole("switch", { name: "بره وقت الشغل كمان" });
  await expect(late).not.toBeChecked();
  await late.click();
  await expect(late).toBeChecked();
  await clean(page, "on");
  await late.click();
  await expect(late).not.toBeChecked();
  await page.keyboard.press("Escape");

  // As if the service of the browser delivered it
  const cdp = await context.newCDPSession(page);
  const registration = new Promise<string>((found) => {
    cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
      if (registrations[0]) found(registrations[0].registrationId);
    });
  });
  await cdp.send("ServiceWorker.enable");
  const registrationId = await registration;
  const arrive = (letter: object) =>
    cdp.send("ServiceWorker.deliverPushMessage", {
      origin: baseURL as string,
      registrationId,
      data: JSON.stringify({ body: "كلام", ...letter }),
    });
  const [worker] = context.serviceWorkers();
  if (!worker) throw new Error("No service worker");
  const shown = () =>
    worker.evaluate(async () => {
      const self = globalThis as unknown as { registration: ServiceWorkerRegistration };
      return (await self.registration.getNotifications()).map((n) => n.title);
    });
  await page.bringToFront();
  await arrive({ title: "وهو قاعد عليه", tag: "notice:1", href: "/customers" });
  await arrive({ title: "تجربة", tag: "test", href: "/board", always: true });
  await expect.poll(shown).toEqual(["تجربة"]);
  // Somewhere else now
  await page.goto("about:blank");
  // The page that was left may count as open for a moment longer.
  await expect(async () => {
    await arrive({ title: "عميل جديد", tag: "chat:1", href: "/chat" });
    await page.waitForTimeout(300);
    expect(await shown()).toContain("عميل جديد");
  }).toPass({ timeout: 8_000 });
  await page.goto("/board");
  await worker.evaluate(async () => {
    const self = globalThis as unknown as { registration: ServiceWorkerRegistration; dispatchEvent(e: Event): boolean };
    const [notification] = await self.registration.getNotifications({ tag: "chat:1" });
    const Tap = (globalThis as unknown as { NotificationEvent: new (type: string, init: object) => Event })
      .NotificationEvent;
    self.dispatchEvent(new Tap("notificationclick", { notification }));
  });
  await expect(page).toHaveURL(/\/chat/);
  expect(await shown()).toEqual(["تجربة"]);

  await page.getByRole("button", { name: "قائمة الحساب" }).click();
  await page.getByRole("button", { name: "الإشعارات" }).click();
  await dialog.getByRole("button", { name: /شغّلها|وقّفها هنا/ }).click();
  await expect(dialog.getByRole("button", { name: /شغّلها|وقّفها هنا/ })).toBeVisible();
});

test("an iPhone is first asked to put it on the home screen", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 780 },
    reducedMotion: "reduce",
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  });
  await context.addInitScript(() => Reflect.deleteProperty(window, "PushManager"));
  const page = await context.newPage();
  await signIn(page, "onboarding@abdallah-bakhit.com");
  await expect(page).toHaveURL(/\/board$/);
  await page.getByRole("button", { name: "قائمة الحساب" }).click();
  await page.getByRole("button", { name: "الإشعارات" }).click();
  await expect(page.getByRole("dialog")).toContainText("إضافة إلى الشاشة الرئيسية");
  await clean(page, "iPhone");
});

test("a phone can keep it among its apps, and nobody else reads anything there", async ({ request }) => {
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest).toMatchObject({ display: "standalone", start_url: "/board", dir: "rtl" });
  for (const { src } of [...manifest.icons, { src: "/apple-icon.png" }, { src: "/badge.png" }])
    expect((await request.get(src)).headers()["content-type"], src).toBe("image/png");
  expect((await request.get("/sw.js")).headers()["content-type"]).toContain("javascript");
  expect((await request.post(`/api/notices/${crypto.randomUUID()}/seen`)).status()).toBe(401);
});
