import { eq, sql } from "drizzle-orm";
import { FOLLOW_UP_AFTER_DAYS } from "@/lib/journey";
import { days } from "@/lib/plural";
import type { Actor } from "@/lib/policy";
import { db } from "../db";
import { settings } from "../db/schema";
import { assertCan } from "../errors";
import { recordEvent } from "../events/record";

const FOLLOW_UP = "follow_up_after_days";

/** BR-14: how many quiet days a deal may have. */
export async function followUpAfter(): Promise<number> {
  const [row] = await db.select().from(settings).where(eq(settings.key, FOLLOW_UP));
  return typeof row?.value === "number" ? row.value : FOLLOW_UP_AFTER_DAYS;
}
/** The same number inside a query */
export const followUpAfterSql = sql`coalesce((select ("value" #>> '{}')::int from "settings" where "key" = ${FOLLOW_UP}), ${FOLLOW_UP_AFTER_DAYS}::int)`;

export async function setFollowUpAfter(actor: Actor, value: number) {
  assertCan(actor, "settings.manage");
  await db.transaction(async (tx) => {
    await tx
      .insert(settings)
      .values({ key: FOLLOW_UP, value })
      .onConflictDoUpdate({ target: settings.key, set: { value } });
    const what = `خلّى «تحتاج متابعة» بعد ${days(value)} من غير تواصل`;
    await recordEvent(tx, { type: "settings.changed", actorId: actor.id, data: { what } });
  });
}
