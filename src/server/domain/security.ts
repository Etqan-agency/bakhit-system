import { and, eq, exists, gt, like, ne, or, sql } from "drizzle-orm";
import type { Actor } from "@/lib/policy";
import { isTwoFactorFor, requiredOf, TWO_FACTOR_FOR, type TwoFactorFor } from "@/lib/two-factor";
import { db, type Tx } from "../db";
import { pushDevices, sessions, settings, twoFactors, users, verifications } from "../db/schema";
import { assertCan, DomainError } from "../errors";
import { recordEvent } from "../events/record";
import { notify } from "./notices";

const KEY = "two_factor_for";

export async function twoFactorFor(): Promise<TwoFactorFor> {
  const [row] = await db.select().from(settings).where(eq(settings.key, KEY));
  return isTwoFactorFor(row?.value) ? row.value : "nobody";
}
export async function setTwoFactorFor(actor: Actor, value: TwoFactorFor) {
  assertCan(actor, "settings.manage");
  await db.transaction(async (tx) => {
    await tx.insert(settings).values({ key: KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
    const what = `خلّى الدخول بخطوتين: ${TWO_FACTOR_FOR[value]}`;
    await recordEvent(tx, { type: "settings.changed", actorId: actor.id, data: { what } });
  });
}
export const twoFactorRequired = async (actor: Actor) => requiredOf(await twoFactorFor(), actor.level);
/** BR-28. Until they set it up, this person sees that screen and no other page. */
export const mustSetUp = async (actor: Actor) => !actor.twoFactor && (await twoFactorRequired(actor));

/** Devices that were told not to ask for the code again. Better Auth keeps them among the verifications. */
const forgetDevices = (tx: Tx | typeof db, userId: string) =>
  tx
    .delete(verifications)
    .where(and(eq(verifications.value, userId), like(verifications.identifier, "trust-device-%")));

/** Better Auth has just turned it on or off for the person themselves. */
export async function twoFactorTurned(userId: string, on: boolean) {
  await db.transaction(async (tx) => {
    const [person] = await tx.select().from(users).where(eq(users.id, userId));
    if (!person) return;
    await forgetDevices(tx, userId);
    const type = on ? "user.two_factor_on" : "user.two_factor_off";
    await recordEvent(tx, { type, actorId: userId, data: { userId, name: person.name } });
  });
}
/** After a new password: a device that was trusted under the old one proves itself again. */
export const passwordReset = (userId: string) => forgetDevices(db, userId);

async function clear(tx: Tx, actor: Actor | null, person: { id: string; name: string }) {
  await tx.delete(twoFactors).where(eq(twoFactors.userId, person.id));
  await tx.update(users).set({ twoFactorEnabled: false }).where(eq(users.id, person.id));
  await forgetDevices(tx, person.id);
  // The phone may be in somebody else's hands.
  await tx.delete(sessions).where(eq(sessions.userId, person.id));
  const data = { userId: person.id, name: person.name };
  await recordEvent(tx, { type: "user.two_factor_reset", actorId: actor?.id ?? null, data });
  await notify(tx, actor, [person.id], {
    type: "security.reset",
    customerId: null,
    data: { by: actor?.name ?? null },
    important: true,
  });
}
/** BR-29: for whoever lost both the phone and the backup codes. Their password still has to be right. */
export async function resetTwoFactor(actor: Actor, userId: string) {
  await db.transaction(async (tx) => {
    const [person] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!person) throw new DomainError("الموظف ده مش موجود.");
    assertCan(actor, "user.manage", person);
    if (!person.twoFactorEnabled) throw new DomainError(`${person.name} مش مشغّل الدخول بخطوتين.`);
    await clear(tx, actor, person);
  });
}
/** From the server itself, when there is no manager left to ask: `deploy/crm unlock`. Null = everybody. */
export const unlock = (email: string | null) =>
  db.transaction(async (tx) => {
    const locked = and(eq(users.twoFactorEnabled, true), email ? eq(users.email, email.toLowerCase()) : undefined);
    const people = await tx.select().from(users).where(locked).for("update");
    for (const person of people) await clear(tx, null, person);
    return people.map((p) => p.email);
  });

const elsewhere = (actor: Actor, sessionId: string) => and(eq(sessions.userId, actor.id), ne(sessions.id, sessionId));
/** One that ran out still counts while its phone gets notifications. */
export const otherSessions = (actor: Actor, sessionId: string) =>
  db.$count(
    sessions,
    and(
      elsewhere(actor, sessionId),
      or(
        gt(sessions.expiresAt, new Date()),
        exists(db.select({ one: sql`1` }).from(pushDevices).where(eq(pushDevices.sessionId, sessions.id))),
      ),
    ),
  );
export const endOtherSessions = (actor: Actor, sessionId: string) =>
  db.transaction(async (tx) => {
    await tx.delete(sessions).where(elsewhere(actor, sessionId));
    await forgetDevices(tx, actor.id);
  });
