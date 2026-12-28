import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, notInArray, or, sql } from "drizzle-orm";
import { cairoDay } from "@/lib/dates";
import type { IssueType, Slot } from "@/lib/labels";
import { type Actor, REQUESTERS, standsFor } from "@/lib/policy";
import { db, type Tx } from "../db";
import { customerOwners, customers, issues, userFunctions, users } from "../db/schema";
import { DomainError } from "../errors";
import { recordEvent } from "../events/record";
import { changeCustomer, claimSlot, customerScope, mustBeCovered, unsolved } from "./customers";
import { notify } from "./notices";
import { mustBeWorking } from "./operations";

/**
 * A customer has one specialist at a time: the holder of the technical slot, who has all of its open issues.
 * The slot fills with the first issue taken and empties with the last one solved (BR-12).
 */
const holderOf = async (tx: Tx, customerId: string, slot: Slot) => {
  const [holder] = await tx
    .select({ id: users.id, name: users.name })
    .from(customerOwners)
    .innerJoin(users, eq(users.id, customerOwners.userId))
    .where(and(eq(customerOwners.customerId, customerId), eq(customerOwners.slot, slot)));
  return holder;
};

export const listSpecialists = () =>
  db
    .select({ id: users.id, name: users.name })
    .from(users)
    .innerJoin(userFunctions, and(eq(userFunctions.userId, users.id), eq(userFunctions.function, "technical")))
    .where(eq(users.status, "active"))
    .orderBy(asc(users.name));

const fields = {
  id: issues.id,
  title: issues.title,
  type: issues.type,
  status: issues.status,
  createdAt: issues.createdAt,
  solvedAt: issues.solvedAt,
  reopened: issues.reopenedCount,
  specialist: { id: users.id, name: users.name },
};

/** The caller has checked access. Open ones first. */
export const issuesOf = (customerId: string) =>
  db
    .select(fields)
    .from(issues)
    .leftJoin(users, eq(users.id, issues.specialistId))
    .where(eq(issues.customerId, customerId))
    .orderBy(sql`${issues.solvedAt} desc nulls first`, asc(issues.createdAt));
export type CustomerIssue = Awaited<ReturnType<typeof issuesOf>>[number];

export async function issuesDesk(actor: Actor) {
  const scope = await customerScope(actor);
  const leads = actor.level === "gm" || actor.level === "dept_manager";
  const list = (where: ReturnType<typeof and>) =>
    db
      .select({
        ...fields,
        customer: { id: customers.id, name: customers.name, stage: customers.stage },
        // Solving the last issue takes the customer out of the specialist's hands, but not out of their results.
        readable: scope ? sql<boolean>`(${scope})` : sql<boolean>`true`,
        slots: sql<
          Slot[]
        >`array(select ${customerOwners.slot}::text from ${customerOwners} where ${customerOwners.customerId} = ${customers.id} and ${inArray(customerOwners.userId, standsFor(actor))})`,
      })
      .from(issues)
      .innerJoin(customers, eq(customers.id, issues.customerId))
      .leftJoin(users, eq(users.id, issues.specialistId))
      .where(where);
  const me = inArray(issues.specialistId, standsFor(actor));
  const month = sql`date_trunc('month', ${cairoDay()}::timestamp) at time zone 'Africa/Cairo'`;
  const [unclaimed, mine, team, solved, held] = await Promise.all([
    list(and(unsolved, isNull(issues.specialistId), scope)).orderBy(asc(issues.createdAt)),
    list(and(unsolved, me)).orderBy(asc(issues.createdAt)),
    list(
      and(unsolved, isNotNull(issues.specialistId), notInArray(issues.specialistId, standsFor(actor)), scope),
    ).orderBy(asc(issues.createdAt)),
    list(and(eq(issues.status, "solved"), gte(issues.solvedAt, month), or(me, scope ?? sql`true`))).orderBy(
      desc(issues.solvedAt),
    ),
    db
      .select({
        id: customers.id,
        name: customers.name,
        stage: customers.stage,
        since: customerOwners.assignedAt,
        open: count(issues.id),
      })
      .from(customerOwners)
      .innerJoin(customers, eq(customers.id, customerOwners.customerId))
      .leftJoin(issues, and(eq(issues.customerId, customers.id), unsolved))
      .where(and(inArray(customerOwners.userId, standsFor(actor)), eq(customerOwners.slot, "technical")))
      .groupBy(customers.id, customerOwners.assignedAt)
      .orderBy(asc(customerOwners.assignedAt)),
  ]);
  /** Hints for the buttons. Each change is checked again. */
  const hint = ({ slots, ...row }: (typeof mine)[number]) => ({
    ...row,
    may: {
      solve: row.readable && (leads || slots.includes("technical")),
      reopen: row.readable && (leads || slots.some((s) => REQUESTERS.includes(s))),
    },
  });
  return {
    unclaimed: unclaimed.map(hint),
    mine: mine.map(hint),
    team: team.map(hint),
    solved: solved.map(hint),
    customers: held,
  };
}
type Desk = Awaited<ReturnType<typeof issuesDesk>>;
export type DeskIssue = Desk["mine"][number];
export type HeldCustomer = Desk["customers"][number];

async function qualified(tx: Tx, userId: string) {
  const [person] = await tx
    .select({ id: users.id, name: users.name })
    .from(users)
    .innerJoin(userFunctions, and(eq(userFunctions.userId, users.id), eq(userFunctions.function, "technical")))
    .where(and(eq(users.id, userId), eq(users.status, "active")));
  return person;
}
async function appoint(tx: Tx, actor: Actor, customerId: string, person: { id: string; name: string }) {
  await tx
    .insert(customerOwners)
    .values({ customerId, slot: "technical", userId: person.id, assignedBy: actor.id })
    .onConflictDoNothing();
  // Whatever was waiting for a specialist has one now.
  await tx
    .update(issues)
    .set({ specialistId: person.id })
    .where(and(eq(issues.customerId, customerId), unsolved, isNull(issues.specialistId)));
  const data = { slot: "technical" as const, userId: person.id, name: person.name };
  await recordEvent(tx, { type: "customer.assigned", actorId: actor.id, customerId, data });
}

export type NewIssue = { customerId: string; type: IssueType; title: string; specialistId: string | null };
export const raiseIssue = (actor: Actor, { customerId, type, title, specialistId }: NewIssue) =>
  changeCustomer(actor, customerId, "operations.request", async (tx, customer) => {
    mustBeWorking(customer);
    await mustBeCovered(tx, customerId);
    const holder = await holderOf(tx, customerId, "technical");
    const chosen = !holder && specialistId ? await qualified(tx, specialistId) : null;
    if (!holder && specialistId && !chosen) throw new DomainError("الموظف ده مش أخصائي تقني.");
    const specialist = holder ?? chosen;
    await tx
      .insert(issues)
      .values({ customerId, type, title, specialistId: specialist?.id ?? null, raisedBy: actor.id });
    await recordEvent(tx, { type: "issue.raised", actorId: actor.id, customerId, data: { title, type } });
    if (chosen) await appoint(tx, actor, customerId, chosen);
    const data = { by: actor.name, titles: [title] };
    await notify(tx, actor, [specialist?.id], { type: "issue.assigned", customerId, data });
  });

type IssueRef = { customerId: string; id: string };
const changeIssue = <T>(
  actor: Actor,
  { customerId, id }: IssueRef,
  permission: "issue.work" | "operations.request",
  run: (tx: Tx, issue: typeof issues.$inferSelect) => Promise<T>,
) =>
  changeCustomer(actor, customerId, permission, async (tx, customer) => {
    mustBeWorking(customer);
    const [issue] = await tx
      .select()
      .from(issues)
      .where(and(eq(issues.customerId, customerId), eq(issues.id, id)));
    if (!issue) throw new DomainError("المشكلة دي مش موجودة.");
    return run(tx, issue);
  });

export const startIssue = (actor: Actor, input: IssueRef) =>
  changeIssue(actor, input, "issue.work", async (tx, issue) => {
    if (issue.status === "solved") throw new DomainError("المشكلة دي اتحلت خلاص.");
    if (!issue.specialistId) throw new DomainError("المشكلة دي لسه محتاجة أخصائي يستلمها.");
    if (issue.status === "in_progress") return;
    await tx.update(issues).set({ status: "in_progress" }).where(eq(issues.id, issue.id));
    const { customerId, title } = issue;
    await recordEvent(tx, { type: "issue.started", actorId: actor.id, customerId, data: { title } });
  });

/** Taking one issue takes the customer: its other open issues come along. */
export async function claimIssue(actor: Actor, input: IssueRef) {
  await claimSlot(actor, { customerId: input.customerId, slot: "technical" });
  await startIssue(actor, input);
}

/** BR-12: one issue at a time. BR-13: the people working with the customer hear about it. Returns how many are left. */
export const solveIssue = (actor: Actor, input: IssueRef) =>
  changeIssue(actor, input, "issue.work", async (tx, issue) => {
    if (issue.status === "solved") throw new DomainError("المشكلة دي اتحلت خلاص.");
    const { customerId, title } = issue;
    await tx.update(issues).set({ status: "solved", solvedAt: new Date() }).where(eq(issues.id, issue.id));
    await recordEvent(tx, { type: "issue.solved", actorId: actor.id, customerId, data: { title } });
    const left = await tx.$count(issues, and(eq(issues.customerId, customerId), unsolved));
    const specialist = await holderOf(tx, customerId, "technical");
    if (!left && specialist) {
      await tx
        .delete(customerOwners)
        .where(and(eq(customerOwners.customerId, customerId), eq(customerOwners.slot, "technical")));
      const data = { slot: "technical" as const, name: specialist.name };
      await recordEvent(tx, { type: "customer.released", actorId: null, customerId, data });
    }
    const [operator, manager] = [
      await holderOf(tx, customerId, "operations"),
      await holderOf(tx, customerId, "account_manager"),
    ];
    const data = { by: actor.name, title, left };
    await notify(tx, actor, [operator?.id, manager?.id], { type: "issue.solved", customerId, data });
    return left;
  });

/** It came back: to whoever has the customer's issues now, or else to the one who solved it. */
export const reopenIssue = (actor: Actor, input: IssueRef) =>
  changeIssue(actor, input, "operations.request", async (tx, issue) => {
    if (issue.status !== "solved") return;
    const { customerId, title } = issue;
    const holder = await holderOf(tx, customerId, "technical");
    const solver = !holder && issue.specialistId ? await qualified(tx, issue.specialistId) : undefined;
    const specialist = holder ?? solver;
    await tx
      .update(issues)
      .set({
        status: "open",
        solvedAt: null,
        specialistId: specialist?.id ?? null,
        reopenedCount: issue.reopenedCount + 1,
      })
      .where(eq(issues.id, issue.id));
    await recordEvent(tx, { type: "issue.reopened", actorId: actor.id, customerId, data: { title } });
    if (solver) await appoint(tx, actor, customerId, solver);
    const data = { by: actor.name, title };
    await notify(tx, actor, [specialist?.id], { type: "issue.reopened", customerId, data });
  });
