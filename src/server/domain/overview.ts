import { and, count, desc, eq, isNotNull, ne } from "drizzle-orm";
import type { Stage } from "@/lib/labels";
import type { Actor } from "@/lib/policy";
import { db } from "../db";
import { customers, events, users } from "../db/schema";
import { customerScope } from "./customers";
import { notLost } from "./team";

/** What people did last on the customers this person sees. What is late has a page of its own, and would fill this one. */
export const latestEvents = async (actor: Actor) =>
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
    .where(and(isNotNull(events.customerId), ne(events.type, "deadline.passed"), await customerScope(actor)))
    .orderBy(desc(events.at))
    .limit(6);
export type Latest = Awaited<ReturnType<typeof latestEvents>>;

/** "المسار": how many customers this person sees in each stage, without the lost and the finished */
export async function stagesOf(actor: Actor): Promise<Partial<Record<Stage, number>>> {
  const rows = await db
    .select({ stage: customers.stage, n: count() })
    .from(customers)
    .where(and(await customerScope(actor), ne(customers.stage, "done"), notLost))
    .groupBy(customers.stage);
  return Object.fromEntries(rows.map((r) => [r.stage, r.n]));
}
