import { createECDH, hkdfSync } from "node:crypto";
import { generateRequestDetails } from "web-push";
import type { Letter } from "@/lib/push";
import { env } from "./env";

/**
 * What this server signs with, so the browsers' services take messages for its users from nobody else. Made from
 * AUTH_SECRET: nothing more to set up or to lose. With another secret every device asks again when it is next opened.
 */
const keys = (() => {
  const curve = createECDH("prime256v1");
  const secret = Buffer.from(hkdfSync("sha256", env.AUTH_SECRET, "", "web-push", 32));
  curve.setPrivateKey(secret);
  return { publicKey: curve.getPublicKey("base64url"), privateKey: secret.toString("base64url") };
})();
export const pushKey = keys.publicKey;

/** The services of the browsers. The address comes from the browser, and the server must not be sent anywhere else. */
const SERVICES =
  /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)$/;
export function isPushService(endpoint: string): boolean {
  const url = URL.canParse(endpoint) ? new URL(endpoint) : null;
  return url?.protocol === "https:" && !url.port && SERVICES.test(url.hostname);
}

/** Whom a service writes to when something is wrong with the messages. It has to be a public address. */
const CONTACT = env.APP_URL.startsWith("https:") ? env.APP_URL : "https://example.com";
/** A phone that is off gets it within a day. Later it is no longer news. */
const KEPT_SECONDS = 86_400;
const PATIENCE = 10_000;
export type Device = { endpoint: string; p256dh: string; auth: string };
/** `gone`: the browser no longer wants any. `later`: the service is busy or out of reach. */
export async function deliver(device: Device, letter: Letter): Promise<"sent" | "gone" | "later" | "refused"> {
  const { endpoint, p256dh, auth } = device;
  if (!isPushService(endpoint)) return "gone";
  try {
    const { headers, body } = generateRequestDetails({ endpoint, keys: { p256dh, auth } }, JSON.stringify(letter), {
      vapidDetails: { subject: CONTACT, ...keys },
      TTL: KEPT_SECONDS,
      urgency: "high",
    });
    const { "Content-Length": _, ...rest } = headers;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: rest as Record<string, string>,
      body: new Uint8Array(body),
      redirect: "error",
      signal: AbortSignal.timeout(PATIENCE),
    });
    if (response.ok) return "sent";
    if (response.status === 404 || response.status === 410) return "gone";
    if (response.status === 429 || response.status >= 500) return "later";
    console.error("[push]", new URL(endpoint).hostname, response.status, (await response.text()).slice(0, 200));
    return "refused";
  } catch (error) {
    console.error("[push]", error instanceof Error ? error.message : error);
    return "later";
  }
}
