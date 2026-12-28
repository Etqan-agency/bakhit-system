import { and, eq, gt, isNull, notExists, sql } from "drizzle-orm";
import type { NoticeData, NoticeType } from "@/lib/notices";
import type { Actor } from "@/lib/policy";
import { db, type Tx } from "../db";
import { notifications, snoozes } from "../db/schema";
import { announce } from "../live";
import { queuePushes } from "./push";

type Notice<K extends NoticeType> = { type: K; customerId: string | null; data: NoticeData[K]; important?: boolean };
/** In the transaction of the change it tells about. Nobody is told about what they did themselves. */
export async function notify<K extends NoticeType>(
  tx: Tx,
  /** null = the system itself */
  actor: Actor | null,
  to: (string | null | undefined)[],
  notice: Notice<K>,
) {
  const people = [...new Set(to)].filter((id) => typeof id === "string" && id !== actor?.id) as string[];
  if (!people.length) return;
  const rows = await tx
    .insert(notifications)
    .values(people.map((userId) => ({ userId, ...notice })))
    .returning({ id: notifications.id, userId: notifications.userId });
  await queuePushes(
    tx,
    rows.map((r) => ({ userId: r.userId, itemKey: `notice:${r.id}` })),
  );
  await announce(tx, { k: "needs", to: people });
}

export const readNotice = (actor: Actor, id: string) =>
  db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.id, id), eq(notifications.userId, actor.id), isNull(notifications.readAt)));
/** Everything the bell shows. What was put off is not among it, and was promised to come back. */
export const readAllNotices = (actor: Actor) =>
  db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.userId, actor.id),
        isNull(notifications.readAt),
        notExists(
          db
            .select({ one: sql`1` })
            .from(snoozes)
            .where(
              and(
                eq(snoozes.userId, actor.id),
                eq(snoozes.itemKey, sql`'notice:' || ${notifications.id}`),
                gt(snoozes.until, sql`now()`),
              ),
            ),
        ),
      ),
    );
