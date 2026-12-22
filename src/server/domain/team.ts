import { and, asc, desc, eq, gte, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import { cairoDay, startOf } from "@/lib/dates";
import { type JobFunction, NEEDS, type Slot, type Stage } from "@/lib/labels";
import type { Actor } from "@/lib/policy";
import { type Db, db } from "../db";
import {
  activities,
  customerOwners,
  customers,
  departments,
  events,
  issues,
  leaves,
  notifications,
  tasks,
  userFunctions,
  users,
} from "../db/schema";
import { assertCan, DomainError } from "../errors";
import { recordEvent } from "../events/record";
import { unsolved } from "./customers";
import { notify } from "./notices";
import { actorOf } from "./people";

/** A lost deal is nobody's work any more. */
export const notLost = sql`not (${customers.stage} = 'sales' and coalesce((select d."column"::text from deals d where d.customer_id = ${customers.id} order by d.created_at desc limit 1), '') = 'lost')`;
/** Being the seller of a customer that is long in operations is history, not work. */
export const inWork = and(
  or(
    ...(Object.keys(NEEDS) as Stage[])
      .filter((stage) => NEEDS[stage].length)
      .map((stage) => and(eq(customers.stage, stage), inArray(customerOwners.slot, NEEDS[stage]))),
    eq(customerOwners.slot, "technical"),
  ),
  notLost,
) as SQL;

/** The colleagues a manager answers for: everyone, or their department. */
const within = (actor: Actor) =>
  actor.level === "gm" ? undefined : eq(users.departmentId, actor.departmentId ?? actor.id);

/** Who they are, what each one carries, and when they last did something. */
export async function crew(actor: Actor) {
  assertCan(actor, "team.read");
  const today = cairoDay();
  const morning = startOf(today);
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      level: users.level,
      departmentId: users.departmentId,
      department: departments.name,
      presence: users.presence,
      functions: sql<
        JobFunction[]
      >`array(select ${userFunctions.function}::text from ${userFunctions} where ${userFunctions.userId} = ${users.id} order by 1)`,
      customers:
        sql`(select count(distinct ${customers.id}) from ${customerOwners} join ${customers} on ${customers.id} = ${customerOwners.customerId} where ${customerOwners.userId} = ${users.id} and ${inWork})`.mapWith(
          Number,
        ),
      tasks: db.$count(tasks, and(eq(tasks.assigneeId, users.id), isNull(tasks.doneAt))),
      late: db.$count(
        tasks,
        and(eq(tasks.assigneeId, users.id), isNull(tasks.doneAt), sql`${tasks.dueOn} < ${today}::date`),
      ),
      issues: db.$count(issues, and(eq(issues.specialistId, users.id), unsolved)),
      actions:
        sql`(select count(*) from ${events} where ${events.actorId} = ${users.id} and ${events.at} >= ${morning.toISOString()}::timestamptz) + (select count(*) from ${activities} where ${activities.actorId} = ${users.id} and ${activities.at} >= ${morning.toISOString()}::timestamptz)`.mapWith(
          Number,
        ),
      lastAt: sql<
        string | null
      >`greatest((select max(${events.at}) from ${events} where ${events.actorId} = ${users.id}), (select max(${activities.at}) from ${activities} where ${activities.actorId} = ${users.id}))`,
      awayUntil: sql<
        string | null
      >`(select max(${leaves.endsOn})::text from ${leaves} where ${leaves.userId} = ${users.id} and ${today}::date between ${leaves.startsOn} and ${leaves.endsOn})`,
    })
    .from(users)
    .leftJoin(departments, eq(departments.id, users.departmentId))
    .where(and(eq(users.status, "active"), within(actor)))
    .orderBy(asc(departments.sort), asc(users.name));
  return rows.map((r) => ({
    ...r,
    lastAt: r.lastAt ? new Date(r.lastAt) : null,
    load: r.customers + r.tasks + r.issues,
  }));
}
export type Mate = Awaited<ReturnType<typeof crew>>[number];

/** The same figures per department, for whoever sees more than one */
export function byDepartment(team: Mate[]) {
  const names = [...new Set(team.map((m) => m.department).filter((d) => d !== null))];
  return names.map((name) => {
    const people = team.filter((m) => m.department === name);
    const sum = (key: "customers" | "tasks" | "late" | "issues") => people.reduce((n, m) => n + m[key], 0);
    return {
      name,
      people: people.length,
      open: sum("tasks") + sum("issues"),
      customers: sum("customers"),
      late: sum("late"),
    };
  });
}

/** A colleague this manager may look after, or a refusal */
export async function mateOf(actor: Actor, userId: string, action: "user.view_board" | "user.manage"): Promise<Actor> {
  const person = await actorOf(userId);
  if (person?.status !== "active") throw new DomainError("الموظف ده مش موجود عندك.");
  assertCan(actor, action, person);
  return person;
}

/** "عرض العمل": everything one person holds right now, not just how much. */
export async function workOf(actor: Actor, userId: string) {
  assertCan(actor, "team.read");
  const [person] = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(and(eq(users.id, userId), within(actor)));
  if (!person) throw new DomainError("الموظف ده مش موجود عندك.");
  return { person, ...(await held(db, userId)) };
}
export type HeldWork = Awaited<ReturnType<typeof workOf>>;

export async function held(conn: Db, userId: string) {
  const slots = await conn
    .select({ id: customers.id, name: customers.name, stage: customers.stage, slot: customerOwners.slot })
    .from(customerOwners)
    .innerJoin(customers, eq(customers.id, customerOwners.customerId))
    .where(and(eq(customerOwners.userId, userId), inWork))
    .orderBy(asc(customers.name));
  const open = await conn
    .select({
      id: tasks.id,
      title: tasks.title,
      dueOn: tasks.dueOn,
      customer: { id: customers.id, name: customers.name },
    })
    .from(tasks)
    .innerJoin(customers, eq(customers.id, tasks.customerId))
    .where(and(eq(tasks.assigneeId, userId), isNull(tasks.doneAt)))
    .orderBy(sql`${tasks.dueOn} asc nulls last`, asc(tasks.createdAt));
  const trouble = await conn
    .select({
      id: issues.id,
      title: issues.title,
      status: issues.status,
      customer: { id: customers.id, name: customers.name },
    })
    .from(issues)
    .innerJoin(customers, eq(customers.id, issues.customerId))
    .where(and(eq(issues.specialistId, userId), unsolved))
    .orderBy(asc(issues.createdAt));
  return { slots: slots as { id: string; name: string; stage: Stage; slot: Slot }[], tasks: open, issues: trouble };
}

/** A friendly tap on the shoulder. One at a time: the next one waits until this one was seen. */
export async function nudge(actor: Actor, { userId, text }: { userId: string; text: string | null }) {
  const person = await mateOf(actor, userId, "user.view_board");
  await db.transaction(async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
    const waiting = await tx.$count(
      notifications,
      and(
        eq(notifications.userId, userId),
        eq(notifications.type, "nudge"),
        isNull(notifications.readAt),
        sql`${notifications.data} ->> 'by' = ${actor.name}`,
      ),
    );
    if (waiting) throw new DomainError(`${person.name} لسه ما شافش النكزة اللي فاتت.`);
    await notify(tx, actor, [userId], { type: "nudge", customerId: null, data: { by: actor.name, text } });
  });
}

const SEEN_AGAIN_AFTER = 3_600_000;
/** An employee's board, opened by their manager: written down once an hour, not on every refresh. */
export async function viewBoard(actor: Actor, userId: string): Promise<Actor> {
  const person = await mateOf(actor, userId, "user.view_board");
  await db.transaction(async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, actor.id)).for("update");
    const [before] = await tx
      .select({ id: events.id })
      .from(events)
      .where(
        and(
          eq(events.actorId, actor.id),
          eq(events.type, "board.viewed"),
          gte(events.at, new Date(Date.now() - SEEN_AGAIN_AFTER)),
          sql`${events.data} ->> 'userId' = ${userId}`,
        ),
      )
      .limit(1);
    if (before) return;
    await recordEvent(tx, { type: "board.viewed", actorId: actor.id, data: { userId, name: person.name } });
  });
  return person;
}

/** What was decided about people and settings, the latest first. The customers' own story is in their files. */
export async function audit(actor: Actor, limit = 60) {
  assertCan(actor, "settings.manage");
  return db
    .select({ id: events.id, type: events.type, data: events.data, at: events.at, by: users.name })
    .from(events)
    .leftJoin(users, eq(users.id, events.actorId))
    .where(isNull(events.customerId))
    .orderBy(desc(events.at))
    .limit(limit);
}
