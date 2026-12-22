import { expect, type Page } from "@playwright/test";

const startedAt = Date.now();
const MAILPIT = "http://127.0.0.1:8035/api/v1";
const SEED_PASSWORD = "Bakhit-local-2026";
/** The smallest picture there is, for uploads */
export const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

export async function signIn(page: Page, email: string, password = SEED_PASSWORD) {
  // Everyone from an address of their own, as Caddy would report it: the limit on signing in counts per address.
  const part = () => 1 + Math.floor(Math.random() * 250);
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.${part()}.${part()}.${part()}` });
  await page.goto("/login");
  await page.getByLabel("البريد الإلكتروني").fill(email);
  await page.getByLabel("كلمة المرور", { exact: true }).fill(password);
  await page.getByRole("button", { name: "دخول", exact: true }).click();
}

export async function linkFromEmail(to: string, after = new Date(startedAt)): Promise<string> {
  let id: string | undefined;
  await expect
    .poll(async () => {
      const found = await (await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:${to}`)}`)).json();
      // Mailpit keeps earlier runs, so only a letter from this one counts.
      id = found.messages.find((m: { ID: string; Created: string }) => Date.parse(m.Created) >= after.getTime())?.ID;
      return id;
    })
    .toBeTruthy();
  const { Text } = await (await fetch(`${MAILPIT}/message/${id}`)).json();
  return /https?:\/\/\S+/.exec(Text)?.[0] as string;
}
