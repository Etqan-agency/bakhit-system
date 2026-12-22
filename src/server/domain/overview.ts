import { and, count, desc, eq, isNotNull } from "drizzle-orm";
import type { Stage } from "@/lib/labels";
import type { Actor } from "@/lib/policy";
import { db } from "../db";
import { customers, events, users } from "../db/schema";
import { customerScope } from "./customers";

export async function overview(actor: Actor) {
  const scope = await customerScope(actor);
  const [byStage, latest] = await Promise.all([
    db.select({ stage: customers.stage, total: count() }).from(customers).where(scope).groupBy(customers.stage),
    db
      .select({
        id: events.id,
        type: events.type,
        data: events.data,
        at: events.at,
        customer: customers.name,
        actor: users.name,
      })
      .from(events)
      .innerJoin(customers, eq(customers.id, events.customerId))
      .leftJoin(users, eq(users.id, events.actorId))
      .where(and(isNotNull(events.customerId), scope))
      .orderBy(desc(events.at))
      .limit(6),
  ]);
  return {
    byStage: Object.fromEntries(byStage.map((r) => [r.stage, r.total])) as Partial<Record<Stage, number>>,
    latest,
  };
}
