import { addPushDevice, removePushDevice } from "./actions";

/**
 * Whether this browser gives notifications while the system is closed. `install`: an iPhone, which does so only for
 * what is on its home screen. `denied`: refused once, so only the browser's own settings can allow it again.
 */
export type DeviceState = "on" | "off" | "denied" | "install" | "unsupported";

/** Who turned it on here. The next person at the same computer has to ask for themselves. */
const OWNER = "push";
const isApple = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isInstalled = () => window.matchMedia("(display-mode: standalone)").matches;
const isPossible = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isOwnedBy = (userId: string) => localStorage.getItem(OWNER) === userId;

const current = async () => (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription();

export async function deviceState(userId: string): Promise<DeviceState> {
  if (!isPossible()) return isApple() && !isInstalled() ? "install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  return Notification.permission === "granted" && isOwnedBy(userId) && (await current()) ? "on" : "off";
}

const sameKey = (a: ArrayBuffer | null, b: Uint8Array) =>
  a !== null && a.byteLength === b.length && new Uint8Array(a).every((byte, i) => byte === b[i]);
const bytes = (base64url: string) =>
  Uint8Array.from(atob(base64url.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Tells the server where to reach this browser now, for this person and this session */
async function register(key: string) {
  await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
  const { pushManager } = await navigator.serviceWorker.ready;
  const wanted = bytes(key);
  let found = await pushManager.getSubscription();
  // Made for a server that signed with another key
  if (found && !sameKey(found.options.applicationServerKey, wanted)) {
    await found.unsubscribe();
    found = null;
  }
  found ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
  const { endpoint, keys } = found.toJSON();
  return addPushDevice({ endpoint: endpoint ?? "", p256dh: keys?.p256dh ?? "", auth: keys?.auth ?? "" });
}

/** On a tap only: browsers ignore a site that asks by itself. */
export async function turnOn(userId: string, key: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if ((await Notification.requestPermission()) !== "granted") {
    return { ok: false, error: "المتصفح ما سمحش بالإشعارات." };
  }
  const result = await register(key);
  if (result.ok) localStorage.setItem(OWNER, userId);
  return result;
}
export async function turnOff() {
  localStorage.removeItem(OWNER);
  const found = await current();
  if (!found) return;
  await removePushDevice(found.endpoint);
  await found.unsubscribe();
}
export const endpointHere = async () => (await current())?.endpoint ?? "";

/** After signing in again, or when the browser changed its address meanwhile */
export async function keepRegistered(userId: string, key: string) {
  if (!isPossible() || Notification.permission !== "granted" || !isOwnedBy(userId)) return;
  await register(key).catch((error) => console.warn("[push]", error));
}
