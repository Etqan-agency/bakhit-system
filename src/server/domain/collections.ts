import { and, asc, desc, eq, exists, gte, inArray, isNotNull, isNull, lt, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { addDays, addMonths, cairoDay, monthOf } from "@/lib/dates";
import { daysBetween, daysSince } from "@/lib/journey";
import { type Actor, can, PAYMENT_SLOTS, standsFor } from "@/lib/policy";
import { db, type Tx } from "../db";
import { contacts, customerOwners, customers, deals, instalments, users } from "../db/schema";
import { DomainError } from "../errors";
import { recordEvent } from "../events/record";
import { changeCustomer, customerScope } from "./customers";

/** The SQL twin of `payments.read` in lib/policy.ts. tests/collections.test.ts holds them together. */
function paymentScope(actor: Actor): SQL | undefined {
  if (can(actor, "collections.read_all")) return undefined;
  const who =
    actor.level === "employee" || !actor.departmentId
      ? inArray(users.id, standsFor(actor))
      : or(inArray(users.id, standsFor(actor)), eq(users.departmentId, actor.departmentId));
  return exists(
    db
      .select({ one: sql`1` })
      .from(customerOwners)
      .innerJoin(users, eq(users.id, customerOwners.userId))
      .where(and(eq(customerOwners.customerId, customers.id), inArray(customerOwners.slot, PAYMENT_SLOTS), who)),
  );
}

const reminder = alias(users, "reminder");
const confirmer = alias(users, "confirmer");
async function select(actor: Actor, where: SQL | undefined) {
  const contact = db
    .select({ name: contacts.name, phone: contacts.phone })
    .from(contacts)
    .where(eq(contacts.customerId, customers.id))
    .orderBy(desc(contacts.isPrimary), asc(contacts.createdAt))
    .limit(1)
    .as("contact");
  // The account manager talks to the customer; before there is one, it is still the seller.
  const follower = db
    .select({ name: users.name })
    .from(customerOwners)
    .innerJoin(users, eq(users.id, customerOwners.userId))
    .where(and(eq(customerOwners.customerId, customers.id), inArray(customerOwners.slot, PAYMENT_SLOTS)))
    .orderBy(sql`${customerOwners.slot} = 'account_manager' desc`)
    .limit(1)
    .as("follower");
  const scope = await customerScope(actor);
  const all = can(actor, "collections.read_all");
  const followed = exists(
    db
      .select({ one: sql`1` })
      .from(customerOwners)
      .where(
        and(
          eq(customerOwners.customerId, customers.id),
          inArray(customerOwners.slot, PAYMENT_SLOTS),
          inArray(customerOwners.userId, standsFor(actor)),
        ),
      ),
  );
  const rows = await db
    .select({
      id: instalments.id,
      customer: { id: customers.id, name: customers.name },
      contact: { name: contact.name, phone: contact.phone },
      follower: follower.name,
      seq: instalments.seq,
      parts: sql<number>`(select count(*)::int from instalments part where part.deal_id = ${instalments.dealId})`,
      amount: instalments.amount,
      dueOn: instalments.dueOn,
      dealId: deals.id,
      dealValue: deals.value,
      isRenewal: deals.isRenewal,
      remindedAt: instalments.remindedAt,
      remindedBy: reminder.name,
      receivedAt: instalments.receivedAt,
      confirmedBy: confirmer.name,
      method: instalments.method,
      readable: scope ? sql<boolean>`(${scope})` : sql<boolean>`true`,
      followed: sql<boolean>`${followed}`,
    })
    .from(instalments)
    .innerJoin(deals, eq(deals.id, instalments.dealId))
    .innerJoin(customers, eq(customers.id, deals.customerId))
    .leftJoinLateral(contact, sql`true`)
    .leftJoinLateral(follower, sql`true`)
    .leftJoin(reminder, eq(reminder.id, instalments.remindedBy))
    .leftJoin(confirmer, eq(confirmer.id, instalments.confirmedBy))
    .where(and(paymentScope(actor), where))
    .orderBy(asc(instalments.dueOn), asc(customers.name), asc(instalments.seq));
  // Hints for the buttons. The change itself is checked again.
  return rows.map(({ followed, ...r }) => ({
    ...r,
    may: {
      remind: all || actor.level !== "dept_viewer",
      confirm: all || (actor.level === "dept_manager" && !followed),
    },
  }));
}
export type PaymentRow = Awaited<ReturnType<typeof select>>[number];

/** Everything still owed, soonest first */
export const outstanding = (actor: Actor) => select(actor, isNull(instalments.receivedAt));
/** One customer's payments. Empty for anyone who may not see them. */
export const paymentsOf = (actor: Actor, customerId: string) => select(actor, eq(customers.id, customerId));

const WEEKS = 8;
const total = (rows: PaymentRow[]) => ({ count: rows.length, amount: rows.reduce((n, r) => n + r.amount, 0) });
/** The figures and the chart, from the same rows the list shows */
export function summarise(rows: PaymentRow[], today = cairoDay()) {
  const between = (from: number, to: number) =>
    rows.filter((r) => {
      const left = daysBetween(today, r.dueOn);
      return left >= from && left <= to;
    });
  return {
    all: total(rows),
    late: total(rows.filter((r) => r.dueOn < today)),
    month: total(between(0, 30)),
    weeks: Array.from({ length: WEEKS }, (_, i) => ({
      from: addDays(today, i * 7),
      amount: total(between(i * 7, i * 7 + 6)).amount,
    })),
  };
}

export const PERIODS = { month: "الشهر ده", last: "الشهر اللي فات", quarter: "آخر 3 شهور" } as const;
export type Period = keyof typeof PERIODS;
/** What came in, latest first */
export async function received(actor: Actor, period: Period) {
  const thisMonth = monthOf(cairoDay());
  const from = period === "month" ? thisMonth : addMonths(thisMonth, period === "last" ? -1 : -2);
  const day = sql`(${instalments.receivedAt} at time zone 'Africa/Cairo')::date`;
  const rows = await select(
    actor,
    and(
      isNotNull(instalments.receivedAt),
      gte(day, sql`${from}::date`),
      period === "last" ? lt(day, sql`${thisMonth}::date`) : undefined,
    ),
  );
  return rows.sort((a, b) => Number(b.receivedAt) - Number(a.receivedAt));
}

type PaymentRef = { customerId: string; id: string };
const changePayment = (
  actor: Actor,
  { customerId, id }: PaymentRef,
  permission: "payments.remind" | "payments.confirm",
  run: (tx: Tx, payment: typeof instalments.$inferSelect) => Promise<void>,
) =>
  changeCustomer(actor, customerId, permission, async (tx) => {
    const [found] = await tx
      .select({ payment: instalments })
      .from(instalments)
      .innerJoin(deals, eq(deals.id, instalments.dealId))
      .where(and(eq(instalments.id, id), eq(deals.customerId, customerId)));
    if (!found) throw new DomainError("الدفعة دي مش موجودة. حدّث الصفحة.");
    await run(tx, found.payment);
  });

export type Confirmation = PaymentRef & { receivedOn: string; method: string };
/** The system records a transfer that already happened. It never takes money itself. */
export const confirmPayment = (actor: Actor, input: Confirmation) =>
  changePayment(actor, input, "payments.confirm", async (tx, payment) => {
    if (payment.receivedAt) throw new DomainError("زميلك أكّد استلام الدفعة دي قبلك.");
    const today = cairoDay();
    if (input.receivedOn > today) throw new DomainError("تاريخ الاستلام لسه ما جاش.");
    if (daysBetween(input.receivedOn, today) > 365) throw new DomainError("تاريخ الاستلام قديم زيادة. راجعه.");
    // Noon, so that the day stays the same day in Cairo in winter and in summer.
    const receivedAt = input.receivedOn === today ? new Date() : new Date(`${input.receivedOn}T12:00:00Z`);
    const { method, customerId } = input;
    await tx
      .update(instalments)
      .set({ receivedAt, confirmedBy: actor.id, method })
      .where(eq(instalments.id, payment.id));
    const data = { amount: payment.amount, method };
    await recordEvent(tx, { type: "payment.confirmed", actorId: actor.id, customerId, data });
  });

/** A confirmation on the wrong row is taken back, and both stay in the story. */
export const revertPayment = (actor: Actor, input: PaymentRef) =>
  changePayment(actor, input, "payments.confirm", async (tx, payment) => {
    if (!payment.receivedAt) return;
    await tx
      .update(instalments)
      .set({ receivedAt: null, confirmedBy: null, method: null })
      .where(eq(instalments.id, payment.id));
    const data = { amount: payment.amount };
    await recordEvent(tx, { type: "payment.reverted", actorId: actor.id, customerId: input.customerId, data });
  });

/** So that nobody calls the same customer twice about the same money. */
export const remindPayment = (actor: Actor, input: PaymentRef) =>
  changePayment(actor, input, "payments.remind", async (tx, payment) => {
    if (payment.receivedAt) throw new DomainError("الدفعة دي وصلت خلاص.");
    if (payment.remindedAt && daysSince(payment.remindedAt) === 0) {
      throw new DomainError("العميل اتفكّر النهارده. استنى رده.");
    }
    await tx
      .update(instalments)
      .set({ remindedAt: new Date(), remindedBy: actor.id })
      .where(eq(instalments.id, payment.id));
    const data = { amount: payment.amount, dueOn: payment.dueOn };
    await recordEvent(tx, { type: "payment.reminded", actorId: actor.id, customerId: input.customerId, data });
  });
