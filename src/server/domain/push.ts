import { and, eq, inArray, ne, sql } from "drizzle-orm";
import type { Actor } from "@/lib/policy";
import { TEST_LETTER } from "@/lib/push";
import { db, type Tx } from "../db";
import { pushDevices, pushes } from "../db/schema";
import { DomainError } from "../errors";
import { type Device, deliver, isPushService } from "../web-push";

/** Long enough for a conversation that is open on the screen to count as read */
const PAUSE = sql`now() + interval '5 seconds'`;
async function put(tx: Tx, items: { userId: string; itemKey: string }[]) {
  if (!items.length) return;
  await tx
    .insert(pushes)
    .values(items.map((i) => ({ ...i, dueAt: PAUSE })))
    .onConflictDoUpdate({ target: [pushes.userId, pushes.itemKey], set: { dueAt: PAUSE, attempts: 0 } });
}
/**
 * For the devices of these people, in the transaction of the change itself. Whether it still waits for them, and what
 * it says, is looked up by `sendPushes` when it leaves: what was read or removed meanwhile never does.
 */
export async function queuePushes(tx: Tx, items: { userId: string; itemKey: string }[]) {
  if (!items.length) return;
  const reachable = await tx
    .selectDistinct({ userId: pushDevices.userId })
    .from(pushDevices)
    .where(inArray(pushDevices.userId, [...new Set(items.map((i) => i.userId))]));
  const ids = new Set(reachable.map((r) => r.userId));
  await put(
    tx,
    items.filter((i) => ids.has(i.userId)),
  );
}
export async function queueForAll(tx: Tx, actor: Actor, itemKey: string) {
  const people = await tx
    .selectDistinct({ userId: pushDevices.userId })
    .from(pushDevices)
    .where(ne(pushDevices.userId, actor.id));
  await put(
    tx,
    people.map(({ userId }) => ({ userId, itemKey })),
  );
}

/** A browser belongs to whoever is signed in there. Each visit says it again, because browsers change the address. */
export async function addDevice(actor: Actor, sessionId: string, device: Device) {
  if (!isPushService(device.endpoint)) throw new DomainError("المتصفح ده مش مدعوم. جرّب Chrome أو Safari.");
  const values = { ...device, userId: actor.id, sessionId };
  await db.insert(pushDevices).values(values).onConflictDoUpdate({ target: pushDevices.endpoint, set: values });
}
const own = (actor: Actor, endpoint: string) =>
  and(eq(pushDevices.userId, actor.id), eq(pushDevices.endpoint, endpoint));
export const removeDevice = (actor: Actor, endpoint: string) => db.delete(pushDevices).where(own(actor, endpoint));

/** "ابعت تجربة": right away and to this device only */
export async function tryDevice(actor: Actor, endpoint: string) {
  const [device] = await db.select().from(pushDevices).where(own(actor, endpoint));
  const result = device ? await deliver(device, TEST_LETTER) : "gone";
  if (result === "gone") throw new DomainError("الجهاز ده مش متسجّل. وقّف الإشعارات وشغّلها تاني.");
  if (result !== "sent") throw new DomainError("ما اتبعتش. اتأكد من النت وجرّب كمان شوية.");
}
