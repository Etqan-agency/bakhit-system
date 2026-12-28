import { and, eq, inArray, sql } from "drizzle-orm";
import type { Actor } from "@/lib/policy";
import { db, type Tx } from "../db";
import {
  announcementAcks,
  files,
  messageFiles,
  messageMentions,
  messages,
  notifications,
  type rooms,
} from "../db/schema";
import { DomainError } from "../errors";
import { recordEvent } from "../events/record";
import { announce } from "../live";
import { discard } from "../storage";
import { excerpt, findRoom, mayPost, readers, rightsOver } from "./chat";
import { notify } from "./notices";
import { queueForAll } from "./push";

type Row = typeof messages.$inferSelect;
type Held = { message: Row; room: typeof rooms.$inferSelect; rights: ReturnType<typeof rightsOver>; writes: boolean };

/** Holds the message until the change is saved, so two changes of it follow one another. */
async function holding<T>(actor: Actor, id: string, run: (tx: Tx, held: Held) => Promise<T>) {
  const [known] = await db.select({ roomId: messages.roomId }).from(messages).where(eq(messages.id, id));
  const found = known && (await findRoom(actor, known.roomId));
  if (!found) throw new DomainError("الرسالة دي مش موجودة.");
  const { room } = found;
  return db.transaction(async (tx) => {
    const [message] = await tx.select().from(messages).where(eq(messages.id, id)).for("update");
    if (!message) throw new DomainError("الرسالة دي مش موجودة.");
    const writes = await mayPost(tx, actor, room, message.replyToId !== null);
    const result = await run(tx, { message, room, writes, rights: rightsOver(actor, room, message, writes) });
    await announce(tx, { k: "room", id: room.id });
    return result;
  });
}
const refuse = (actor: Actor, { message, writes }: Held) =>
  new DomainError(
    message.authorId !== actor.id
      ? "تقدر تغيّر الرسايل اللي إنت كتبتها بس."
      : writes
        ? "عدّى يوم على الرسالة، فبقت جزء من الكلام اللي اتقال."
        : "العميل بقى مع زميل تاني، فمش هينفع تغيّر رسايلك هنا.",
  );

/** What the bell keeps of a message goes along with it. */
const noticesOf = (userIds: string[], messageId: string) =>
  and(inArray(notifications.userId, userIds), sql`${notifications.data} ->> 'messageId' = ${messageId}`);
const authorOf = async (tx: Tx, messageId: string | null) =>
  messageId
    ? (await tx.select({ id: messages.authorId }).from(messages).where(eq(messages.id, messageId))).map((m) => m.id)
    : [];

/** `again`: an announcement whose meaning changed waits for everyone's "اطّلعت" once more. */
export type MessageEdit = { id: string; body: string; mentions: string[]; again: boolean };
/** BR-26 */
export const editMessage = (actor: Actor, { id, mentions, again, ...input }: MessageEdit) =>
  holding(actor, id, async (tx, held) => {
    const { message, room, rights } = held;
    if (message.removedAt) throw new DomainError("الرسالة دي اتمسحت.");
    if (!rights.edit) throw refuse(actor, held);
    const body = input.body.trim();
    if (!body && !(await tx.$count(messageFiles, eq(messageFiles.messageId, id)))) {
      throw new DomainError("الرسالة فاضية. لو مش عايزها امسحها.");
    }
    if (again && room.kind === "announcements") {
      await tx.delete(announcementAcks).where(eq(announcementAcks.messageId, id));
      if (!message.replyToId) await queueForAll(tx, actor, `announcement:${id}`);
    }
    if (body === message.body) return;
    await tx.update(messages).set({ body, editedAt: new Date() }).where(eq(messages.id, id));

    const rows = await tx.select().from(messageMentions).where(eq(messageMentions.messageId, id));
    const before = rows.map((m) => m.userId);
    const wanted = new Set(mentions);
    const reach = new Set((await readers(tx, room)).map((p) => p.id));
    const added = [...wanted].filter((userId) => !before.includes(userId) && reach.has(userId));
    const gone = before.filter((userId) => !wanted.has(userId));
    const target = await authorOf(tx, message.replyToId);
    const text = excerpt(body);
    if (gone.length) {
      await tx
        .delete(messageMentions)
        .where(and(eq(messageMentions.messageId, id), inArray(messageMentions.userId, gone)));
      // Whoever published the announcement still has a reply to hear of.
      const uncalled = gone.filter((userId) => !target.includes(userId));
      await tx.delete(notifications).where(noticesOf(uncalled, id));
    }
    await tx
      .update(notifications)
      .set({ data: sql`${notifications.data} || ${JSON.stringify({ text })}::jsonb` })
      .where(noticesOf([...before, ...target], id));
    if (added.length) {
      await tx.insert(messageMentions).values(added.map((userId) => ({ messageId: id, userId })));
      const data = { by: actor.name, roomId: room.id, messageId: id, text };
      // The author of the announcement already heard of this reply.
      const called = added.filter((userId) => !target.includes(userId));
      await notify(tx, actor, called, { type: "chat.mention", customerId: room.customerId, data });
    }
  });

/** BR-27. What was written and sent is really gone. That something was there, and who took it away, stays. */
export async function removeMessage(actor: Actor, id: string) {
  const bytes = await holding(actor, id, async (tx, held) => {
    const { message, room, rights } = held;
    if (message.removedAt) return [];
    if (!rights.remove) throw refuse(actor, held);
    const calls = await tx.delete(messageMentions).where(eq(messageMentions.messageId, id)).returning();
    const heard = [...calls.map((m) => m.userId), ...(await authorOf(tx, message.replyToId))];
    await tx.delete(notifications).where(noticesOf(heard, id));

    const sent = await tx.delete(messageFiles).where(eq(messageFiles.messageId, id)).returning();
    const fileIds = sent.map((f) => f.fileId);
    const gone = await tx.delete(files).where(inArray(files.id, fileIds)).returning();
    if (room.customerId) {
      const entry = { type: "file.removed", actorId: actor.id, customerId: room.customerId } as const;
      for (const { name } of gone) await recordEvent(tx, { ...entry, data: { name } });
    }
    await tx.update(messages).set({ body: "", removedAt: new Date(), removedBy: actor.id }).where(eq(messages.id, id));
    return gone.map((f) => f.storageKey);
  });
  // Only once nothing points at them any more. Bytes that stay behind can no longer be opened by anyone.
  for (const key of bytes) await discard(key).catch((error) => console.error("[files]", error));
}
