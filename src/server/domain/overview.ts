import { and, count, desc, eq, exists, isNotNull, or, type SQL, sql } from "drizzle-orm";
import type { Stage } from "@/lib/labels";
import type { Actor } from "@/lib/policy";
import { db } from "../db";
import { customerOwners, customers, departments, events, users } from "../db/schema";

export const DEPARTMENT_OF_STAGE: Record<Stage, string | null> = {
  sales: "sales",
  onboarding: "relationship",
  operations: "operations",
  subscription: "relationship",
  one_time: "operations",
  done: null,
};

/** The SQL twin of `customer.read` in lib/policy.ts. tests/scope.test.ts holds them together. */
export async function customerScope(actor: Actor): Promise<SQL | undefined> {
  if (actor.level === "gm") return undefined;
  const ownedBy = (condition: SQL) =>
    exists(
      db
        .select({ one: sql`1` })
        .from(customerOwners)
        .innerJoin(users, eq(users.id, customerOwners.userId))
        .where(and(eq(customerOwners.customerId, customers.id), condition)),
    );
  const mine = ownedBy(eq(customerOwners.userId, actor.id));
  if (actor.level === "employee" || !actor.departmentId) return mine;
  const [department] = await db.select().from(departments).where(eq(departments.id, actor.departmentId));
  const stages = (Object.keys(DEPARTMENT_OF_STAGE) as Stage[]).filter(
    (s) => DEPARTMENT_OF_STAGE[s] === department?.key,
  );
  return or(mine, ownedBy(eq(users.departmentId, actor.departmentId)), ...stages.map((s) => eq(customers.stage, s)));
}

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
