import { and, asc, desc, eq, exists, inArray, isNotNull, isNull, lte, notExists, sql } from "drizzle-orm";
import { addDays, addMonths, cairoDay, formatDay, laterDay } from "@/lib/dates";
import {
  alertFor,
  daysBetween,
  fileGaps,
  firstAlert,
  isExpired,
  RENEWAL_ALERTS,
  START_AFTER_DAYS,
  urgency,
} from "@/lib/journey";
import type { Stage } from "@/lib/labels";
import { type Actor, standsFor } from "@/lib/policy";
import { db, type Tx } from "../db";
import {
  branches,
  contacts,
  customerOwners,
  customerServices,
  customers,
  deals,
  issues,
  monthlyReports,
  notifications,
  onboardings,
  plans,
  subscriptionExceptions,
  subscriptions,
  tasks,
  users,
} from "../db/schema";
import { assertCan, DomainError } from "../errors";
import { recordEvent } from "../events/record";
import { changeCustomer, currentDeal, currentTerm, customerScope, moveTo, unsolved } from "./customers";
import { mustShow, type Upload, withUpload } from "./files";
import { standInsToday } from "./leaves";
import { notify } from "./notices";
import { checkTerms, planPayments, type Terms, thePlan } from "./sales";

/** `endsOn` is the last covered day. */
const lastDay = (startsOn: string, months: number) => addDays(addMonths(startsOn, months), -1);
/** Calendar days in, calendar days out. */
export function subscriptionDates(paidOn: string, months: number) {
  const startsOn = addDays(paidOn, START_AFTER_DAYS);
  return { startsOn, endsOn: lastDay(startsOn, months) };
}
/** A renewal continues where the last term ended. After a gap it starts on the day it was paid for. */
export function renewalDates(previousEnd: string, paidOn: string, months: number) {
  const startsOn = laterDay(paidOn, addDays(previousEnd, 1));
  return { startsOn, endsOn: lastDay(startsOn, months) };
}

type Term = typeof subscriptions.$inferSelect;
type Dated = Term & { startsOn: string; endsOn: string };
const isDated = (term: Term | undefined): term is Dated => Boolean(term?.startsOn && term.endsOn);

const term = db
  .select()
  .from(subscriptions)
  .where(eq(subscriptions.customerId, customers.id))
  .orderBy(desc(subscriptions.createdAt))
  .limit(1)
  .as("term");
const ownerOf = (tx: Tx, customerId: string, slot: "operations" | "account_manager") =>
  tx
    .select({ id: customerOwners.userId })
    .from(customerOwners)
    .where(and(eq(customerOwners.customerId, customerId), eq(customerOwners.slot, slot)))
    .then(([owner]) => owner?.id);

/** BR-06, every night: dates and lock for whoever paid 14 days ago, whatever stage the work is in. */
export async function startSubscriptions(today = cairoDay()) {
  const due = await db
    .select({ id: subscriptions.id, customerId: subscriptions.customerId, months: plans.months })
    .from(subscriptions)
    .innerJoin(plans, eq(plans.id, subscriptions.planId))
    .where(and(isNull(subscriptions.lockedAt), lte(subscriptions.paidOn, addDays(today, -START_AFTER_DAYS))));
  let started = 0;
  for (const { id, customerId, months } of due) {
    if (months === null) continue;
    await db.transaction(async (tx) => {
      // The same lock as every other change, so a correction of the deal cannot slip in between.
      await tx.select().from(customers).where(eq(customers.id, customerId)).for("update");
      const waiting = and(eq(subscriptions.id, id), isNull(subscriptions.lockedAt));
      const [one] = await tx.select().from(subscriptions).where(waiting);
      if (!one || one.paidOn > addDays(today, -START_AFTER_DAYS)) return;
      const dates = subscriptionDates(one.paidOn, months);
      await tx
        .update(subscriptions)
        .set({ ...dates, lockedAt: new Date() })
        .where(eq(subscriptions.id, id));
      await recordEvent(tx, { type: "subscription.started", actorId: null, customerId, data: dates });
      started++;
    });
  }
  // Onboarding keeps a customer until it is complete. Everyone else moves on with the clock.
  await db
    .update(customers)
    .set({ stage: "subscription", stageSince: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(customers.stage, "operations"),
        exists(
          db
            .select({ one: sql`1` })
            .from(subscriptions)
            .where(and(eq(subscriptions.customerId, customers.id), isNotNull(subscriptions.lockedAt))),
        ),
      ),
    );
  return { started };
}

/** Every night: a customer who refused to renew leaves once the term is over and nothing is open any more. */
export async function closeRefused(today = cairoDay()) {
  const over = await db
    .select({ id: customers.id })
    .from(customers)
    .innerJoinLateral(term, sql`true`)
    .where(and(eq(customers.stage, "subscription"), eq(term.renewal, "refused"), sql`${term.endsOn} < ${today}::date`));
  let closed = 0;
  for (const { id } of over) {
    await db.transaction(async (tx) => {
      const [customer] = await tx.select().from(customers).where(eq(customers.id, id)).for("update");
      const current = await currentTerm(tx, id);
      if (customer?.stage !== "subscription" || current?.renewal !== "refused") return;
      const open =
        (await tx.$count(tasks, and(eq(tasks.customerId, id), isNull(tasks.doneAt)))) +
        (await tx.$count(issues, and(eq(issues.customerId, id), unsolved)));
      if (open) return;
      await moveTo(tx, id, "done");
      await recordEvent(tx, { type: "subscription.ended", actorId: null, customerId: id, data: {} });
      closed++;
    });
  }
  return { closed };
}

/** BR-08, every morning: 30, 15 and 7 days ahead, to the account manager, whoever stands in for them, and nobody else. Each warning goes out once. */
export async function alertRenewals(today = cairoDay()) {
  const ending = await db
    .select({
      customerId: customers.id,
      subscriptionId: term.id,
      startsOn: term.startsOn,
      endsOn: term.endsOn,
      userId: customerOwners.userId,
    })
    .from(customers)
    .innerJoinLateral(term, sql`true`)
    .innerJoin(
      customerOwners,
      and(eq(customerOwners.customerId, customers.id), eq(customerOwners.slot, "account_manager")),
    )
    .where(
      and(
        inArray(term.renewal, ["none", "followed_up"]),
        sql`${term.endsOn} between ${today}::date and ${today}::date + ${sql.raw(String(RENEWAL_ALERTS[0]))}`,
      ),
    );
  const standIns = await standInsToday(db, today);
  let sent = 0;
  await db.transaction(async (tx) => {
    for (const { customerId, subscriptionId, startsOn, endsOn, userId } of ending) {
      if (!startsOn || !endsOn) continue;
      const left = daysBetween(today, endsOn);
      const milestone = alertFor(left, firstAlert(startsOn, endsOn));
      if (!milestone) continue;
      const told = await tx
        .select({ userId: notifications.userId })
        .from(notifications)
        .where(
          and(
            eq(notifications.type, "renewal.due"),
            sql`${notifications.data} @> ${JSON.stringify({ subscriptionId, milestone, endsOn })}::jsonb`,
          ),
        );
      const to = [userId, ...standIns.filter((s) => s.userId === userId).map((s) => s.substituteId)].filter(
        (id) => !told.some((t) => t.userId === id),
      );
      const data = { subscriptionId, milestone, endsOn, left };
      const important = milestone === RENEWAL_ALERTS[2];
      await notify(tx, null, to, { type: "renewal.due", customerId, data, important });
      sent += to.length;
    }
  });
  return { sent };
}

/** The live term of a customer, refusing whatever makes a renewal meaningless. */
async function renewable(tx: Tx, customerId: string): Promise<Dated> {
  const current = await currentTerm(tx, customerId);
  if (!current) throw new DomainError("العميل ده مالوش اشتراك.");
  if (!isDated(current)) throw new DomainError("الاشتراك لسه ما بدأش.");
  if (current.startsOn > cairoDay()) {
    throw new DomainError(`الاشتراك متجدد خلاص لحد ${formatDay(new Date(current.endsOn), true)}.`);
  }
  return current;
}

export const followUpRenewal = (actor: Actor, { customerId, note }: { customerId: string; note: string }) =>
  changeCustomer(actor, customerId, "account.manage", async (tx) => {
    const current = await renewable(tx, customerId);
    await tx
      .update(subscriptions)
      .set({ renewal: "followed_up", renewalNote: note, renewalAt: new Date() })
      .where(eq(subscriptions.id, current.id));
    await recordEvent(tx, { type: "renewal.followed_up", actorId: actor.id, customerId, data: { note } });
  });

export const refuseRenewal = (actor: Actor, { customerId, reason }: { customerId: string; reason: string }) =>
  changeCustomer(actor, customerId, "account.manage", async (tx) => {
    const current = await renewable(tx, customerId);
    await tx
      .update(subscriptions)
      .set({ renewal: "refused", renewalNote: reason, renewalAt: new Date() })
      .where(eq(subscriptions.id, current.id));
    await recordEvent(tx, { type: "renewal.refused", actorId: actor.id, customerId, data: { reason } });
  });

/** `endsOn` is the end of the term the person was looking at, so two clicks or two people renew it once. */
export type Renewal = Terms & { endsOn: string };
/** A new term with its own deal and payments. The dates are known, so it is locked from the start (BR-06). */
export async function renewSubscription(actor: Actor, input: Renewal, receipt: Upload) {
  checkTerms(input);
  mustShow(receipt);
  const { customerId, planId, value, paidOn, payments, endsOn } = input;
  const renew = async (tx: Tx, file: { id: string }) => {
    const current = await renewable(tx, customerId);
    if (current.endsOn !== endsOn) {
      throw new DomainError(
        `الاشتراك اتغيّر من شوية وبقى لحد ${formatDay(new Date(current.endsOn), true)}. حدّث الصفحة.`,
      );
    }
    const plan = await thePlan(tx, planId);
    if (plan.months === null) throw new DomainError("اختار خطة اشتراك، مش خدمة لمرة واحدة.");
    const dates = renewalDates(current.endsOn, paidOn, plan.months);
    const before = await currentDeal(tx, customerId);
    const now = new Date();
    const [deal] = await tx
      .insert(deals)
      .values({
        customerId,
        column: "won",
        isRenewal: true,
        planId,
        value,
        paidOn,
        branchesCount: before?.branchesCount,
        receiptFileId: file.id,
        lastContactAt: now,
        closedAt: now,
      })
      .returning();
    if (!deal) throw new Error("Insert returned nothing.");
    await planPayments(tx, deal.id, payments);
    await tx.update(subscriptions).set({ renewal: "renewed", renewalAt: now }).where(eq(subscriptions.id, current.id));
    await tx.insert(subscriptions).values({ customerId, planId, value, paidOn, ...dates, lockedAt: now });
    const [customer] = await tx.select().from(customers).where(eq(customers.id, customerId));
    if (customer?.stage === "operations" || customer?.stage === "done") await moveTo(tx, customerId, "subscription");
    const data = { plan: plan.name, value, ...dates };
    await recordEvent(tx, { type: "renewal.done", actorId: actor.id, customerId, data });
    // BR-09: operations was waiting for this.
    const told = [await ownerOf(tx, customerId, "operations")];
    const news = { by: actor.name, endsOn: dates.endsOn };
    await notify(tx, actor, told, { type: "subscription.renewed", customerId, data: news });
  };
  await withUpload(actor, customerId, receipt, renew, "account.manage");
}

export type Exception = { customerId: string; startsOn: string; endsOn: string; reason: string };
/** BR-07: the only way to move locked dates. By the general manager, with a reason that stays on record. */
export async function makeException(actor: Actor, { customerId, startsOn, endsOn, reason }: Exception) {
  assertCan(actor, "subscription.make_exception");
  if (endsOn <= startsOn) throw new DomainError("نهاية الاشتراك لازم تكون بعد بدايته.");
  await changeCustomer(actor, customerId, "customer.read", async (tx, customer) => {
    const current = await currentTerm(tx, customerId);
    if (!isDated(current)) throw new DomainError("الاشتراك لسه ما بدأش، فمفيش تاريخ مقفول يتغيّر.");
    if (customer.stage === "done") throw new DomainError("الشغل مع العميل اتقفل. جدّد الاشتراك بدل ما تغيّر تاريخه.");
    const before = { startsOn: current.startsOn, endsOn: current.endsOn };
    const after = { startsOn, endsOn };
    if (before.startsOn === startsOn && before.endsOn === endsOn) throw new DomainError("التواريخ زي ما هي.");
    await tx.insert(subscriptionExceptions).values({
      subscriptionId: current.id,
      before,
      after,
      reason,
      approvedBy: actor.id,
    });
    await tx.update(subscriptions).set(after).where(eq(subscriptions.id, current.id));
    const data = { before, after, reason };
    await recordEvent(tx, { type: "subscription.exception", actorId: actor.id, customerId, data });
    const told = [await ownerOf(tx, customerId, "account_manager"), await ownerOf(tx, customerId, "operations")];
    await notify(tx, actor, told, { type: "subscription.changed", customerId, data: { by: actor.name, reason } });
  });
}

/** Every term, newest first, with the exceptions made to it. The caller has checked access. */
export async function subscriptionsOf(customerId: string) {
  const [terms, exceptions, [handover]] = await Promise.all([
    db
      .select({
        id: subscriptions.id,
        plan: plans.name,
        value: subscriptions.value,
        paidOn: subscriptions.paidOn,
        startsOn: subscriptions.startsOn,
        endsOn: subscriptions.endsOn,
        renewal: subscriptions.renewal,
        note: subscriptions.renewalNote,
      })
      .from(subscriptions)
      .innerJoin(plans, eq(plans.id, subscriptions.planId))
      .where(eq(subscriptions.customerId, customerId))
      .orderBy(desc(subscriptions.createdAt)),
    db
      .select({
        id: subscriptionExceptions.id,
        reason: subscriptionExceptions.reason,
        at: subscriptionExceptions.at,
        by: users.name,
      })
      .from(subscriptionExceptions)
      .innerJoin(subscriptions, eq(subscriptions.id, subscriptionExceptions.subscriptionId))
      .innerJoin(users, eq(users.id, subscriptionExceptions.approvedBy))
      .where(eq(subscriptions.customerId, customerId))
      .orderBy(desc(subscriptionExceptions.at)),
    db.select({ at: onboardings.completedAt }).from(onboardings).where(eq(onboardings.customerId, customerId)),
  ]);
  return { terms, exceptions, handedOverAt: handover?.at ?? null };
}
export type CustomerTerms = Awaited<ReturnType<typeof subscriptionsOf>>;

const holdsAs = (actor: Actor, slots: ("account_manager" | "onboarding")[]) =>
  exists(
    db
      .select({ one: sql`1` })
      .from(customerOwners)
      .where(
        and(
          eq(customerOwners.customerId, customers.id),
          inArray(customerOwners.userId, standsFor(actor)),
          inArray(customerOwners.slot, slots),
        ),
      ),
  );

const IN_CARE: Stage[] = ["operations", "subscription"];
/** The account managers' page. Employees get their own customers and the free ones, managers get their department's. */
export async function accountsDesk(actor: Actor) {
  const vacant = notExists(
    db
      .select({ one: sql`1` })
      .from(customerOwners)
      .where(and(eq(customerOwners.customerId, customers.id), eq(customerOwners.slot, "account_manager"))),
  );
  const contact = db
    .select({ name: contacts.name, phone: contacts.phone })
    .from(contacts)
    .where(eq(contacts.customerId, customers.id))
    .orderBy(desc(contacts.isPrimary), asc(contacts.createdAt))
    .limit(1)
    .as("contact");
  const rows = await db
    .select({
      id: customers.id,
      name: customers.name,
      stage: customers.stage,
      since: customers.stageSince,
      owner: { id: users.id, name: users.name },
      plan: plans.name,
      planId: term.planId,
      value: term.value,
      startsOn: term.startsOn,
      endsOn: term.endsOn,
      renewal: term.renewal,
      note: term.renewalNote,
      noteAt: term.renewalAt,
      contact: { name: contact.name, phone: contact.phone },
      reports: db.$count(
        monthlyReports,
        and(eq(monthlyReports.customerId, customers.id), inArray(monthlyReports.status, ["ready", "in_review"])),
      ),
    })
    .from(customers)
    .leftJoinLateral(term, sql`true`)
    .leftJoinLateral(contact, sql`true`)
    .leftJoin(plans, eq(plans.id, term.planId))
    .leftJoin(
      customerOwners,
      and(eq(customerOwners.customerId, customers.id), eq(customerOwners.slot, "account_manager")),
    )
    .leftJoin(users, eq(users.id, customerOwners.userId))
    .where(
      and(
        inArray(customers.stage, IN_CARE),
        await customerScope(actor),
        actor.level === "employee" ? sql`(${holdsAs(actor, ["account_manager"])} or ${vacant})` : undefined,
      ),
    )
    .orderBy(sql`${term.endsOn} asc nulls last`, asc(customers.name));
  const today = cairoDay();
  const all = rows.map((r) => {
    const left = r.endsOn ? daysBetween(today, r.endsOn) : null;
    return {
      ...r,
      renewal: r.renewal ?? "none",
      left,
      expired: isExpired({ endsOn: r.endsOn, renewal: r.renewal ?? "none" }),
      urgency: urgency(r, today),
      /** renewed ahead of time: nothing to talk about until that term runs */
      ahead: Boolean(r.startsOn && r.startsOn > today),
    };
  });
  const held = all.filter((r) => r.owner);
  return {
    held,
    queue: all.filter((r) => !r.owner),
    renewals: held.filter((r) => !r.ahead && r.left !== null && (r.urgency !== "calm" || r.renewal !== "none")),
    incomplete: await incomplete(actor),
  };
}
export type AccountRow = Awaited<ReturnType<typeof accountsDesk>>["held"][number];

const PAST_SALES: Stage[] = ["onboarding", "operations", "subscription", "one_time"];
/** Won customers whose file still misses something */
async function incomplete(actor: Actor) {
  const deal = db
    .select({ receipt: deals.receiptFileId })
    .from(deals)
    .where(and(eq(deals.customerId, customers.id), eq(deals.column, "won")))
    .orderBy(desc(deals.createdAt))
    .limit(1)
    .as("deal");
  const rows = await db
    .select({
      id: customers.id,
      name: customers.name,
      stage: customers.stage,
      phones: db.$count(
        contacts,
        and(eq(contacts.customerId, customers.id), contacts.isPrimary, isNotNull(contacts.phone)),
      ),
      services: db.$count(customerServices, eq(customerServices.customerId, customers.id)),
      branches: db.$count(branches, eq(branches.customerId, customers.id)),
      receipt: deal.receipt,
    })
    .from(customers)
    .innerJoinLateral(deal, sql`true`)
    .where(
      and(
        inArray(customers.stage, PAST_SALES),
        await customerScope(actor),
        actor.level === "employee" ? holdsAs(actor, ["account_manager", "onboarding"]) : undefined,
      ),
    )
    .orderBy(asc(customers.name));
  return rows
    .map(({ phones, receipt, ...r }) => ({
      id: r.id,
      name: r.name,
      stage: r.stage,
      gaps: fileGaps({
        phone: phones > 0,
        services: r.services,
        branches: r.branches,
        won: true,
        receipt: receipt !== null,
      }),
    }))
    .filter((r) => r.gaps.length);
}
export type IncompleteRow = Awaited<ReturnType<typeof incomplete>>[number];
