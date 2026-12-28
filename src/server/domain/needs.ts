import { and, desc, eq, gt, isNull, lte, ne, notExists, sql } from "drizzle-orm";
import { cairoDay, morningOf } from "@/lib/dates";
import type { Need, NeedKind, NoteKind } from "@/lib/needs";
import { describeNotice, discreetNotice, noticeHref } from "@/lib/notices";
import type { Actor } from "@/lib/policy";
import { db } from "../db";
import {
  announcementAcks,
  customerOwners,
  customers,
  employeeNotes,
  messages,
  notifications,
  reminders,
  rooms,
  snoozes,
  users,
} from "../db/schema";
import { DomainError } from "../errors";
import { announce } from "../live";
import { changeCustomer } from "./customers";
import { notify } from "./notices";
import { queuePushes } from "./push";

/** Everything that waits for this person right now, the important first and then the newest. */
export async function needsYou(actor: Actor): Promise<Need[]> {
  const [notices, notes, due, news, put] = await Promise.all([
    db
      .select({ row: notifications, customer: customers.name })
      .from(notifications)
      .leftJoin(customers, eq(customers.id, notifications.customerId))
      .where(and(eq(notifications.userId, actor.id), isNull(notifications.readAt)))
      .orderBy(desc(notifications.createdAt))
      .limit(50),
    db
      .select({ row: employeeNotes, customer: customers.name, by: users.name })
      .from(employeeNotes)
      .innerJoin(users, eq(users.id, employeeNotes.fromUserId))
      .leftJoin(customers, eq(customers.id, employeeNotes.customerId))
      .where(and(eq(employeeNotes.toUserId, actor.id), isNull(employeeNotes.repliedAt)))
      .orderBy(desc(employeeNotes.createdAt))
      .limit(50),
    db
      .select({ row: reminders, customer: customers.name })
      .from(reminders)
      .innerJoin(customers, eq(customers.id, reminders.customerId))
      .where(and(eq(reminders.userId, actor.id), isNull(reminders.doneAt), lte(reminders.remindAt, sql`now()`)))
      .orderBy(desc(reminders.remindAt))
      .limit(50),
    db
      .select({ row: messages })
      .from(messages)
      .innerJoin(rooms, and(eq(rooms.id, messages.roomId), eq(rooms.kind, "announcements")))
      .innerJoin(users, eq(users.id, actor.id))
      .where(
        and(
          isNull(messages.replyToId),
          isNull(messages.removedAt),
          ne(messages.authorId, actor.id),
          // Nobody has to catch up on what was announced before they joined.
          gt(messages.createdAt, users.createdAt),
          notExists(
            db
              .select({ one: sql`1` })
              .from(announcementAcks)
              .where(and(eq(announcementAcks.messageId, messages.id), eq(announcementAcks.userId, actor.id))),
          ),
        ),
      )
      .orderBy(desc(messages.createdAt))
      .limit(10),
    db
      .select({ key: snoozes.itemKey })
      .from(snoozes)
      .where(and(eq(snoozes.userId, actor.id), gt(snoozes.until, sql`now()`))),
  ]);
  const later = new Set(put.map((s) => s.key));
  const need = (
    kind: NeedKind,
    id: string,
    rest: Omit<Need, "key" | "kind" | "id" | "note"> & Partial<Need>,
  ): Need => ({
    note: null,
    ...rest,
    key: `${kind}:${id}`,
    kind,
    id,
  });
  const about = (id: string | null, name: string | null) => (id && name ? { id, name } : null);
  return [
    ...notices.map(({ row, customer }) =>
      need("notice", row.id, {
        title: describeNotice(row.type, row.data),
        discreet: discreetNotice(row.type, row.data),
        by: null,
        customer: about(row.customerId, customer),
        href: noticeHref(row.type, row.data, row.customerId),
        at: row.createdAt,
        important: row.important,
      }),
    ),
    ...notes.map(({ row, customer, by }) =>
      need("note", row.id, {
        note: row.kind,
        title: row.body,
        by,
        customer: about(row.customerId, customer),
        href: row.customerId ? `/customers/${row.customerId}` : "/board",
        at: row.createdAt,
        important: row.kind === "alert",
      }),
    ),
    ...due.map(({ row, customer }) =>
      need("reminder", row.id, {
        title: row.note ?? "طلبت أفكّرك بالعميل ده",
        by: null,
        customer: about(row.customerId, customer),
        href: `/customers/${row.customerId}`,
        at: row.remindAt,
        // They asked for it themselves.
        important: true,
      }),
    ),
    ...news.map(({ row }) =>
      need("announcement", row.id, {
        title: row.body || "إعلان جديد",
        by: null,
        customer: null,
        href: `/chat/${row.roomId}`,
        at: row.createdAt,
        important: true,
      }),
    ),
  ]
    .filter((n) => !later.has(n.key))
    .sort((a, b) => Number(b.important) - Number(a.important) || b.at.getTime() - a.at.getTime());
}

export async function snooze(actor: Actor, { key, until }: { key: string; until: Date }) {
  if (until <= new Date()) throw new DomainError("اختار وقت جاي.");
  await db
    .insert(snoozes)
    .values({ userId: actor.id, itemKey: key, until })
    .onConflictDoUpdate({ target: [snoozes.userId, snoozes.itemKey], set: { until } });
}

/** Every minute: reminders whose time has come, and snoozes that ran out. The browsers load the bell again. */
export async function wakeNeeds() {
  await db.transaction(async (tx) => {
    const due = await tx
      .update(reminders)
      .set({ firedAt: new Date() })
      .where(and(isNull(reminders.firedAt), isNull(reminders.doneAt), lte(reminders.remindAt, sql`now()`)))
      .returning({ userId: reminders.userId, id: reminders.id });
    const over = await tx
      .delete(snoozes)
      .where(lte(snoozes.until, sql`now()`))
      .returning({ userId: snoozes.userId, itemKey: snoozes.itemKey });
    const to = [...new Set([...due, ...over].map((r) => r.userId))];
    if (to.length) await announce(tx, { k: "needs", to });
    // Of what was put off, only what the bell shows again. The rest waits on the board.
    const back = over.filter((s) => /^(notice|note|reminder|announcement):/.test(s.itemKey));
    await queuePushes(tx, [...due.map((r) => ({ userId: r.userId, itemKey: `reminder:${r.id}` })), ...back]);
  });
}

export type NewNote = { customerId: string; toUserId: string; kind: NoteKind; body: string };
/** BR-17: between colleagues. No page or message that reaches a customer may ever read these. */
export const addNote = (actor: Actor, { customerId, toUserId, kind, body }: NewNote) =>
  changeCustomer(actor, customerId, "customer.update", async (tx) => {
    if (toUserId === actor.id) throw new DomainError("دي لزميلك. عشان تفكّر نفسك استخدم «ذكّرني».");
    const owns = await tx.$count(
      customerOwners,
      and(eq(customerOwners.customerId, customerId), eq(customerOwners.userId, toUserId)),
    );
    if (!owns) throw new DomainError("الملاحظة بتتبعت لحد من المسؤولين عن العميل.");
    const [row] = await tx
      .insert(employeeNotes)
      .values({ customerId, toUserId, fromUserId: actor.id, kind, body })
      .returning({ id: employeeNotes.id });
    await announce(tx, { k: "needs", to: [toUserId] });
    await queuePushes(tx, [{ userId: toUserId, itemKey: `note:${row?.id}` }]);
  });

/** Done, with or without a word back. A question needs the word. */
export const answerNote = (actor: Actor, { id, reply }: { id: string; reply: string | null }) =>
  db.transaction(async (tx) => {
    const open = and(eq(employeeNotes.id, id), eq(employeeNotes.toUserId, actor.id), isNull(employeeNotes.repliedAt));
    const [note] = await tx.select().from(employeeNotes).where(open).for("update");
    if (!note) {
      // Closed already, in another tab for example. Saying "done" twice is fine, but written words must not vanish.
      if (reply) throw new DomainError("الملاحظة دي اتقفلت قبل كده، فالرد ما وصلش.");
      return;
    }
    if (note.kind === "question" && !reply) throw new DomainError("ده سؤال، فمحتاج رد.");
    await tx.update(employeeNotes).set({ reply, repliedAt: new Date() }).where(eq(employeeNotes.id, id));
    const data = { by: actor.name, note: note.body.slice(0, 120), reply };
    await notify(tx, actor, [note.fromUserId], { type: "note.replied", customerId: note.customerId, data });
  });

export type NewReminder = { customerId: string; day: string; note: string | null };
export const addReminder = (actor: Actor, { customerId, day, note }: NewReminder) =>
  changeCustomer(actor, customerId, "customer.read", async (tx) => {
    if (day <= cairoDay()) throw new DomainError("اختار يوم جاي.");
    await tx.insert(reminders).values({ userId: actor.id, customerId, note, remindAt: morningOf(day) });
  });
/** Whether it was seen to, or is no longer wanted */
export const finishReminder = (actor: Actor, id: string) =>
  db
    .update(reminders)
    .set({ doneAt: new Date() })
    .where(and(eq(reminders.id, id), eq(reminders.userId, actor.id), isNull(reminders.doneAt)));

export async function acknowledge(actor: Actor, messageId: string) {
  const [news] = await db
    .select({ authorId: messages.authorId })
    .from(messages)
    .innerJoin(rooms, eq(rooms.id, messages.roomId))
    .where(
      and(
        eq(messages.id, messageId),
        eq(rooms.kind, "announcements"),
        isNull(messages.replyToId),
        isNull(messages.removedAt),
      ),
    );
  if (!news) return;
  await db.transaction(async (tx) => {
    const seen = await tx
      .insert(announcementAcks)
      .values({ messageId, userId: actor.id })
      .onConflictDoNothing()
      .returning({ userId: announcementAcks.userId });
    // Whoever published it watches the count.
    if (seen.length) await announce(tx, { k: "needs", to: [news.authorId] });
  });
}

/** For "إشاراتي ومهامي": what will come back later, and what was asked of colleagues and is still open. */
export async function promised(actor: Actor) {
  const [upcoming, asked] = await Promise.all([
    db
      .select({
        id: reminders.id,
        at: reminders.remindAt,
        note: reminders.note,
        customer: { id: customers.id, name: customers.name },
      })
      .from(reminders)
      .innerJoin(customers, eq(customers.id, reminders.customerId))
      .where(and(eq(reminders.userId, actor.id), isNull(reminders.doneAt), gt(reminders.remindAt, sql`now()`)))
      .orderBy(reminders.remindAt)
      .limit(50),
    db
      .select({
        id: employeeNotes.id,
        at: employeeNotes.createdAt,
        kind: employeeNotes.kind,
        body: employeeNotes.body,
        to: users.name,
        customer: { id: customers.id, name: customers.name },
      })
      .from(employeeNotes)
      .innerJoin(users, eq(users.id, employeeNotes.toUserId))
      .leftJoin(customers, eq(customers.id, employeeNotes.customerId))
      .where(and(eq(employeeNotes.fromUserId, actor.id), isNull(employeeNotes.repliedAt)))
      .orderBy(desc(employeeNotes.createdAt))
      .limit(30),
  ]);
  return { upcoming, asked };
}
