import { and, desc, eq, inArray, isNotNull, isNull, lt, ne, sql } from "drizzle-orm";
import { cairoDay } from "@/lib/dates";
import { type DeadlineRules, readRules } from "@/lib/deadline-rules";
import {
  DEADLINE_KEYS,
  DEADLINES,
  type Deadline,
  dayAfter,
  formatWorkTime,
  isWorkTime,
  laterOf,
  levelOf,
  workDays,
  workingTime,
} from "@/lib/deadlines";
import { type Level, type Slot, WORKING } from "@/lib/labels";
import { formatPounds } from "@/lib/money";
import { things } from "@/lib/plural";
import { type Actor, PAYMENT_SLOTS, SLOT_FUNCTIONS } from "@/lib/policy";
import { MISSING } from "@/lib/work";
import { db } from "../db";
import {
  customerOwners,
  customers,
  deals,
  escalations,
  events,
  instalments,
  issues,
  onboardings,
  settings,
  subscriptions,
  tasks,
  userFunctions,
  users,
} from "../db/schema";
import { assertCan } from "../errors";
import { recordEvent } from "../events/record";
import { unsolved } from "./customers";
import { standInsToday } from "./leaves";
import { notify } from "./notices";
import { vacanciesIn } from "./share";

const KEY = "deadlines";
export async function deadlineSettings(): Promise<DeadlineRules> {
  const [row] = await db.select().from(settings).where(eq(settings.key, KEY));
  return readRules(row?.value);
}
export async function setDeadlines(actor: Actor, rules: DeadlineRules) {
  assertCan(actor, "settings.manage");
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${KEY}))`);
    const [row] = await tx.select().from(settings).where(eq(settings.key, KEY));
    const before = readRules(row?.value);
    const changed = DEADLINE_KEYS.filter((k) => before.days[k] !== rules.days[k]).map(
      (k) => `«${DEADLINES[k].label}» بقى ${rules.days[k] ? workDays(rules.days[k]) : "من غير حد"}`,
    );
    const off = [...new Set(rules.off)].sort();
    if (off.join() !== [...before.off].sort().join()) changed.push("غيّر أيام الإجازة الأسبوعية");
    if (!changed.length) return;
    const value = { ...rules, off };
    await tx.insert(settings).values({ key: KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
    const what = `حدود الوقت: ${changed.join("، ")}`;
    await recordEvent(tx, { type: "settings.changed", actorId: actor.id, data: { what } });
  });
}

type Waiting = {
  kind: Deadline;
  /** what it is about: with `kind`, the same thing is never told twice */
  id: string;
  customer: { id: string; name: string };
  what: string;
  since: Date;
  owner: Owner | null;
  /** the role nobody holds */
  slot?: Slot;
  href: string;
};
type Owner = { id: string; name: string; level: Level; departmentId: string | null };
const about = { id: customers.id, name: customers.name };
const holder = { id: users.id, name: users.name, level: users.level, departmentId: users.departmentId };

/** Everything that has a limit, with the moment it began to wait. Nothing is left out for being recent. */
async function waiting(now: Date): Promise<Waiting[]> {
  const today = cairoDay(now);
  const deal = db
    .select({ column: deals.column, lastContactAt: deals.lastContactAt, createdAt: deals.createdAt })
    .from(deals)
    .where(eq(deals.customerId, customers.id))
    .orderBy(desc(deals.createdAt))
    .limit(1)
    .as("deal");
  const term = db
    .select({ endsOn: subscriptions.endsOn, renewal: subscriptions.renewal, renewalAt: subscriptions.renewalAt })
    .from(subscriptions)
    .where(eq(subscriptions.customerId, customers.id))
    .orderBy(desc(subscriptions.createdAt))
    .limit(1)
    .as("term");
  const ownerIn = (slot: Slot) => and(eq(customerOwners.customerId, customers.id), eq(customerOwners.slot, slot));
  // Whoever talks to the customer: the account manager, and before there is one still the seller.
  const payer = db
    .select({ userId: customerOwners.userId })
    .from(customerOwners)
    .where(and(eq(customerOwners.customerId, customers.id), inArray(customerOwners.slot, PAYMENT_SLOTS)))
    .orderBy(sql`${customerOwners.slot} = 'account_manager' desc`)
    .limit(1)
    .as("payer");
  const [free, fresh, broken, setup, over, late, owed] = await Promise.all([
    vacanciesIn(undefined),
    db
      .select({ customer: about, owner: holder, at: deal.createdAt, given: customerOwners.assignedAt })
      .from(customers)
      .innerJoinLateral(deal, sql`true`)
      .innerJoin(customerOwners, ownerIn("sales"))
      .innerJoin(users, eq(users.id, customerOwners.userId))
      .where(and(eq(customers.stage, "sales"), eq(deal.column, "new"), isNull(deal.lastContactAt))),
    db
      .select({
        id: issues.id,
        title: issues.title,
        type: issues.type,
        at: issues.createdAt,
        reopened: sql<
          string | null
        >`(select max(${events.at}) from ${events} where ${issues.reopenedCount} > 0 and ${events.customerId} = ${issues.customerId} and ${events.type} = 'issue.reopened' and ${events.data} ->> 'title' = ${issues.title})`,
        customer: about,
        owner: holder,
      })
      .from(issues)
      .innerJoin(customers, eq(customers.id, issues.customerId))
      .innerJoin(users, eq(users.id, issues.specialistId))
      .where(unsolved),
    db
      .select({ customer: about, owner: holder, at: onboardings.createdAt, waitingFor: onboardings.waitingFor })
      .from(onboardings)
      .innerJoin(customers, eq(customers.id, onboardings.customerId))
      .innerJoin(customerOwners, ownerIn("onboarding"))
      .innerJoin(users, eq(users.id, customerOwners.userId))
      .where(and(eq(customers.stage, "onboarding"), ne(onboardings.column, "complete"))),
    db
      .select({ customer: about, owner: holder, endsOn: term.endsOn, asked: term.renewalAt })
      .from(customers)
      .innerJoinLateral(term, sql`true`)
      .innerJoin(customerOwners, ownerIn("account_manager"))
      .innerJoin(users, eq(users.id, customerOwners.userId))
      .where(
        and(
          inArray(customers.stage, ["operations", "subscription"]),
          lt(term.endsOn, today),
          inArray(term.renewal, ["none", "followed_up"]),
        ),
      ),
    db
      .select({ id: tasks.id, title: tasks.title, dueOn: tasks.dueOn, customer: about, owner: holder })
      .from(tasks)
      .innerJoin(customers, eq(customers.id, tasks.customerId))
      .innerJoin(users, eq(users.id, tasks.assigneeId))
      .where(
        and(isNull(tasks.doneAt), isNotNull(tasks.dueOn), lt(tasks.dueOn, today), inArray(customers.stage, WORKING)),
      ),
    db
      .select({
        id: instalments.id,
        amount: instalments.amount,
        dueOn: instalments.dueOn,
        remindedAt: instalments.remindedAt,
        customer: about,
        owner: holder,
      })
      .from(instalments)
      .innerJoin(deals, eq(deals.id, instalments.dealId))
      .innerJoin(customers, eq(customers.id, deals.customerId))
      .innerJoinLateral(payer, sql`true`)
      .innerJoin(users, eq(users.id, payer.userId))
      .where(and(isNull(instalments.receivedAt), lt(instalments.dueOn, today))),
  ]);
  const file = (id: string, tab?: string) => `/customers/${id}${tab ? `?tab=${tab}` : ""}`;
  return [
    ...[...free].flatMap(([slot, list]) =>
      list.map(
        ({ id, name, since }): Waiting => ({
          kind: "owner",
          id: `${id}:${slot}`,
          customer: { id, name },
          what: MISSING[slot],
          since,
          owner: null,
          slot,
          href: file(id),
        }),
      ),
    ),
    ...fresh.map(
      ({ customer, owner, at, given }): Waiting => ({
        kind: "contact",
        id: customer.id,
        customer,
        what: "محدش كلّمه لأول مرة",
        // Whoever got the customer this morning is not late since last week.
        since: laterOf(at, given),
        owner,
        href: file(customer.id),
      }),
    ),
    ...broken.map(
      ({ id, title, type, at, reopened, customer, owner }): Waiting => ({
        kind: type === "suspension" ? "suspension" : "issue",
        id,
        customer,
        what: `«${title}» لسه ما اتحلتش`,
        since: laterOf(at, reopened ? new Date(reopened) : null),
        owner,
        href: file(customer.id, "issues"),
      }),
    ),
    ...setup.map(
      ({ customer, owner, at, waitingFor }): Waiting => ({
        kind: "onboarding",
        id: customer.id,
        customer,
        what: waitingFor ? `التجهيز ما خلصش، ومستنيين منه: ${waitingFor}` : "التجهيز ما خلصش",
        since: at,
        owner,
        href: file(customer.id, "onboarding"),
      }),
    ),
    ...over.map(
      ({ customer, owner, endsOn, asked }): Waiting => ({
        kind: "renewal",
        id: customer.id,
        customer,
        what: "اشتراكه خلص ولسه ما اتجددش",
        since: laterOf(dayAfter(endsOn as string), asked),
        owner,
        href: file(customer.id, "subscription"),
      }),
    ),
    ...late.map(
      ({ id, title, dueOn, customer, owner }): Waiting => ({
        kind: "task",
        id,
        customer,
        what: `مهمة «${title}» فات موعدها`,
        since: dayAfter(dueOn as string),
        owner,
        href: file(customer.id, "tasks"),
      }),
    ),
    ...owed.map(
      ({ id, amount, dueOn, remindedAt, customer, owner }): Waiting => ({
        kind: "payment",
        id,
        customer,
        what: `دفعة ${formatPounds(amount)} ج.م ما وصلتش`,
        since: laterOf(dayAfter(dueOn), remindedAt),
        owner,
        href: "/collections",
      }),
    ),
  ];
}

/** Which departments have somebody for each role: where a customer without one is waiting */
async function departmentsBySlot() {
  const rows = await db
    .selectDistinct({ departmentId: users.departmentId, fn: userFunctions.function })
    .from(users)
    .innerJoin(userFunctions, eq(userFunctions.userId, users.id))
    .where(and(eq(users.status, "active"), isNotNull(users.departmentId)));
  return (slot: Slot) => [
    ...new Set(rows.filter((r) => SLOT_FUNCTIONS[slot].includes(r.fn)).map((r) => r.departmentId as string)),
  ];
}

/** Everything past its limit right now, the longest over first */
async function everythingLate(now: Date, rules: DeadlineRules) {
  const [all, departments] = await Promise.all([waiting(now), departmentsBySlot()]);
  return all
    .flatMap((w) => {
      const limit = rules.days[w.kind];
      const waited = workingTime(w.since, now, rules.off);
      const level = levelOf(waited, limit);
      if (!level) return [];
      const departmentIds = w.owner
        ? w.owner.departmentId
          ? [w.owner.departmentId]
          : []
        : w.slot
          ? departments(w.slot)
          : [];
      return [{ ...w, key: `${w.kind}:${w.id}`, waited, limit, level, departmentIds }];
    })
    .sort((a, b) => b.level - a.level || b.waited / b.limit - a.waited / a.limit || a.key.localeCompare(b.key));
}
export type Late = Awaited<ReturnType<typeof everythingLate>>[number];

const HISTORY_DAYS = 30;
/** "عدّى وقته": of the department, or of the company for the general manager. Read from the customers, as they are now. */
export async function lateFor(actor: Actor, now = new Date()) {
  assertCan(actor, "team.read");
  const rules = await deadlineSettings();
  const mine = (ids: string[]) =>
    actor.level === "gm" || (actor.departmentId !== null && ids.includes(actor.departmentId));
  const [late, settled] = await Promise.all([
    everythingLate(now, rules),
    db
      .select({ departmentIds: escalations.departmentIds, level: escalations.level })
      .from(escalations)
      .where(
        sql`${escalations.resolvedAt} > ${new Date(now.getTime() - HISTORY_DAYS * 86_400_000).toISOString()}::timestamptz`,
      ),
  ]);
  return {
    late: late.filter((l) => mine(l.departmentIds)),
    settled: settled.filter((s) => mine(s.departmentIds)).length,
    rules,
  };
}
export type LateList = Awaited<ReturnType<typeof lateFor>>;

/**
 * BR-24, every hour of a working day: past the limit the owner and their manager hear about it, past twice the limit
 * the general manager as well. Each step is told once, and several at a time arrive as one notice.
 */
export async function escalate(now = new Date()) {
  const rules = await deadlineSettings();
  if (!isWorkTime(now, rules.off)) return { waiting: "مش وقت شغل" };
  const [late, bosses, standIns] = await Promise.all([
    everythingLate(now, rules),
    db
      .select({ id: users.id, level: users.level, departmentId: users.departmentId })
      .from(users)
      .where(and(eq(users.status, "active"), inArray(users.level, ["gm", "dept_manager"]))),
    standInsToday(db, cairoDay(now)),
  ]);
  const gms = bosses.filter((b) => b.level === "gm").map((b) => b.id);
  const managersOf = (l: Late) => {
    const found = bosses.filter(
      (b) =>
        b.level === "dept_manager" &&
        b.departmentId &&
        l.departmentIds.includes(b.departmentId) &&
        b.id !== l.owner?.id,
    );
    // Nobody in between: a manager who is late themselves, or a department without one.
    return found.length ? found.map((b) => b.id) : gms;
  };
  return db.transaction(async (tx) => {
    // The worker runs this when it starts as well, maybe while the hourly one is still at it.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('escalate'))`);
    const open = new Map(
      (await tx.select().from(escalations).where(isNull(escalations.resolvedAt))).map((e) => [e.key, e]),
    );
    const tell = new Map<string, Late[]>();
    const add = (ids: string[], l: Late) => {
      for (const id of new Set(ids)) tell.set(id, [...(tell.get(id) ?? []), l]);
    };
    let raised = 0;
    for (const l of late) {
      const before = open.get(l.key);
      open.delete(l.key);
      if (before && before.level >= l.level) continue;
      if (before) {
        await tx.update(escalations).set({ level: l.level }).where(eq(escalations.id, before.id));
        add(gms, l);
      } else {
        const { key, level, departmentIds } = l;
        await tx.insert(escalations).values({ key, level, departmentIds, customerId: l.customer.id, raisedAt: now });
        const standIn = standIns.find((s) => s.userId === l.owner?.id)?.substituteId;
        const holders = [l.owner?.id, standIn].filter((id) => typeof id === "string");
        add([...holders, ...managersOf(l), ...(level === 2 ? gms : [])], l);
        const data = { what: l.what, waited: formatWorkTime(l.waited), limit: workDays(l.limit) };
        await recordEvent(tx, { type: "deadline.passed", actorId: null, customerId: l.customer.id, data });
      }
      raised++;
    }
    // What is left is late no more: done, or the limit was moved.
    const settled = [...open.values()].map((e) => e.id);
    if (settled.length) {
      await tx.update(escalations).set({ resolvedAt: now }).where(inArray(escalations.id, settled));
    }
    const leads = new Set(bosses.map((b) => b.id));
    for (const [userId, list] of tell) {
      const [first] = list;
      if (!first) continue;
      const one = list.length === 1;
      await notify(tx, null, [userId], {
        type: "deadline.passed",
        customerId: one ? first.customer.id : null,
        important: list.some((l) => l.level === 2),
        data: {
          what: one ? first.what : things(list.length),
          waited: one ? formatWorkTime(first.waited) : null,
          // Their own work needs no name on it.
          who: one && first.owner && first.owner.id !== userId ? first.owner.name : null,
          leads: leads.has(userId),
        },
      });
    }
    return { raised, settled: settled.length };
  });
}
