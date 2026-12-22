import { and, desc, eq, isNull } from "drizzle-orm";
import type { NoticeData, NoticeType } from "@/lib/notices";
import type { Actor } from "@/lib/policy";
import { db, type Tx } from "../db";
import { customers, notifications } from "../db/schema";

type Notice<K extends NoticeType> = { type: K; customerId: string; data: NoticeData[K]; important?: boolean };
/** In the transaction of the change it tells about. Nobody is told about what they did themselves. */
export async function notify<K extends NoticeType>(
  tx: Tx,
  /** null = the system itself */
  actor: Actor | null,
  to: (string | null | undefined)[],
  notice: Notice<K>,
) {
  const people = [...new Set(to)].filter((id) => typeof id === "string" && id !== actor?.id) as string[];
  if (people.length) await tx.insert(notifications).values(people.map((userId) => ({ userId, ...notice })));
}

export const unreadNotices = (actor: Actor) =>
  db
    .select({
      id: notifications.id,
      type: notifications.type,
      data: notifications.data,
      at: notifications.createdAt,
      customerId: notifications.customerId,
      customer: customers.name,
    })
    .from(notifications)
    .leftJoin(customers, eq(customers.id, notifications.customerId))
    .where(and(eq(notifications.userId, actor.id), isNull(notifications.readAt)))
    .orderBy(desc(notifications.createdAt))
    .limit(20);
export type UnreadNotice = Awaited<ReturnType<typeof unreadNotices>>[number];

export const readNotice = (actor: Actor, id: string) =>
  db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.id, id), eq(notifications.userId, actor.id), isNull(notifications.readAt)));
