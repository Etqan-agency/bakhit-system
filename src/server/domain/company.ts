import {
  and,
  count,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNotNull,
  lt,
  lte,
  max,
  min,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { addDays, addMonths, cairoDay, earlierDay } from "@/lib/dates";
import type { Actor } from "@/lib/policy";
import { lastMonths, momentsOf, type Span, share } from "@/lib/span";
import { db } from "../db";
import {
  activities,
  customerOwners,
  customers,
  deals,
  instalments,
  issues,
  lostReasons,
  onboardings,
  plans,
  subscriptions,
  users,
} from "../db/schema";
import { assertCan } from "../errors";

/**
 * "أرقام الشركة". Every number is counted from the deals, terms and payments themselves, so it cannot drift away from
 * what the other pages show, and an old month reads the same whenever it is opened.
 */
const within = (column: Parameters<typeof gte>[0], span: Span) => {
  const { start, end } = momentsOf(span);
  return and(gte(column, start), lt(column, end));
};
const sumOf = (column: SQL | typeof deals.value | typeof instalments.amount) =>
  sql`coalesce(sum(${column}), 0)`.mapWith(Number);
const howMany = (condition: SQL | undefined) => sql`count(*) filter (where ${condition})`.mapWith(Number);

/** What the running subscriptions are worth in a month, on each of these days: a year of 12,000 counts as 1,000. */
async function recurringOn(days: string[]) {
  const { rows } = await db.execute<{ day: string; amount: string; customers: number }>(sql`
    select to_char(d.day, 'YYYY-MM-DD') as day, coalesce(sum(term.monthly), 0) as amount, count(term.monthly)::int as customers
    from unnest(array[${sql.join(
      days.map((d) => sql`${d}::date`),
      sql`, `,
    )}]) as d(day)
    left join lateral (
      select distinct on (${subscriptions.customerId}) ${subscriptions.value}::numeric / ${plans.months} as monthly
      from ${subscriptions} inner join ${plans} on ${plans.id} = ${subscriptions.planId}
      where ${subscriptions.startsOn} <= d.day and ${subscriptions.endsOn} >= d.day and ${plans.months} is not null
      order by ${subscriptions.customerId}, ${subscriptions.startsOn} desc
    ) term on true
    group by d.day`);
  const found = new Map(rows.map((r) => [r.day, { amount: Math.round(Number(r.amount)), customers: r.customers }]));
  return (day: string) => found.get(day) ?? { amount: 0, customers: 0 };
}

async function money(span: Span) {
  const [row] = await db
    .select({ amount: sumOf(instalments.amount), count: count() })
    .from(instalments)
    .where(within(instalments.receivedAt, span));
  return row ?? { amount: 0, count: 0 };
}
const newDeal = eq(deals.isRenewal, false);
async function sales(span: Span) {
  const [row] = await db
    .select({
      won: howMany(eq(deals.column, "won")),
      value: sql`coalesce(sum(${deals.value}) filter (where ${eq(deals.column, "won")}), 0)`.mapWith(Number),
      lost: howMany(eq(deals.column, "lost")),
    })
    .from(deals)
    .where(and(newDeal, within(deals.closedAt, span)));
  const { won, value, lost } = row ?? { won: 0, value: 0, lost: 0 };
  return { won, value, lost, rate: share(won, won + lost) };
}
/** Terms whose last day has passed. One that ends today still has today. */
const ended = ({ from, to }: Span, today: string) =>
  and(gte(subscriptions.endsOn, from), lte(subscriptions.endsOn, earlierDay(to, addDays(today, -1))));
async function renewals(span: Span, today: string) {
  const [row] = await db
    .select({ ended: count(), renewed: howMany(eq(subscriptions.renewal, "renewed")) })
    .from(subscriptions)
    .where(ended(span, today));
  const { ended: all, renewed } = row ?? { ended: 0, renewed: 0 };
  return { ended: all, renewed, rate: share(renewed, all) };
}

/** Everyone who came in during the span, and how far each has got by now. Each step holds only people from the one before. */
async function funnel(span: Span) {
  const won = eq(deals.column, "won");
  const offered = or(
    won,
    isNotNull(deals.value),
    exists(
      db
        .select({ one: sql`1` })
        .from(activities)
        .where(and(eq(activities.dealId, deals.id), eq(activities.type, "offer_sent"))),
    ),
  );
  const [row] = await db
    .select({
      came: count(),
      talked: howMany(or(offered, isNotNull(deals.lastContactAt), eq(deals.column, "lost"))),
      offered: howMany(offered),
      won: howMany(won),
      ready: howMany(and(won, isNotNull(onboardings.completedAt))),
      lost: howMany(eq(deals.column, "lost")),
    })
    .from(deals)
    .leftJoin(onboardings, eq(onboardings.customerId, deals.customerId))
    .where(and(newDeal, within(deals.createdAt, span)));
  return row ?? { came: 0, talked: 0, offered: 0, won: 0, ready: 0, lost: 0 };
}

const middle = (from: SQL | typeof deals.createdAt, to: SQL | typeof deals.closedAt) => ({
  // The middle one, not the average: a single customer who took a year would hide how the rest went.
  ms: sql<
    number | null
  >`percentile_cont(0.5) within group (order by extract(epoch from ${to} - ${from}) * 1000)`.mapWith(Number),
  count: count(),
});
async function waits(span: Span) {
  const first = db
    .select({ customerId: activities.customerId, at: min(activities.at).as("first_at") })
    .from(activities)
    .groupBy(activities.customerId)
    .as("first");
  const [talk, win, ready, solved] = await Promise.all([
    db
      .select(middle(deals.createdAt, sql`greatest(${first.at}, ${deals.createdAt})`))
      .from(deals)
      .innerJoin(first, eq(first.customerId, deals.customerId))
      .where(and(newDeal, within(deals.createdAt, span))),
    db
      .select(middle(deals.createdAt, deals.closedAt))
      .from(deals)
      .where(and(newDeal, eq(deals.column, "won"), within(deals.closedAt, span))),
    db
      .select(middle(sql`${onboardings.createdAt}`, sql`${onboardings.completedAt}`))
      .from(onboardings)
      .where(within(onboardings.completedAt, span)),
    db
      .select(middle(sql`${issues.createdAt}`, sql`${issues.solvedAt}`))
      .from(issues)
      .where(and(eq(issues.status, "solved"), within(issues.solvedAt, span))),
  ]);
  const of = (rows: { ms: number | null; count: number }[]) => {
    const [row] = rows;
    return row?.count ? { ms: Number(row.ms), count: row.count } : null;
  };
  return { talk: of(talk), win: of(win), ready: of(ready), solved: of(solved) };
}

const gone = (span: Span, today: string) =>
  db
    .select({
      id: subscriptions.id,
      customer: { id: customers.id, name: customers.name },
      plan: plans.name,
      value: subscriptions.value,
      endsOn: subscriptions.endsOn,
      refused: sql<boolean>`${subscriptions.renewal} = 'refused'`,
      note: subscriptions.renewalNote,
    })
    .from(subscriptions)
    .innerJoin(customers, eq(customers.id, subscriptions.customerId))
    .innerJoin(plans, eq(plans.id, subscriptions.planId))
    .where(and(ended(span, today), sql`${subscriptions.renewal} <> 'renewed'`))
    .orderBy(desc(subscriptions.endsOn), customers.name);

const reasons = (span: Span) =>
  db
    .select({ name: lostReasons.name, count: count() })
    .from(deals)
    .innerJoin(lostReasons, eq(lostReasons.id, deals.lostReasonId))
    .where(and(newDeal, eq(deals.column, "lost"), within(deals.closedAt, span)))
    .groupBy(lostReasons.id)
    .orderBy(desc(count()), lostReasons.name);

/** The same people as in the funnel, by where they came from */
const sources = (span: Span) =>
  db
    .select({
      source: customers.source,
      came: count(),
      won: howMany(eq(deals.column, "won")),
      value: sql`coalesce(sum(${deals.value}) filter (where ${eq(deals.column, "won")}), 0)`.mapWith(Number),
    })
    .from(deals)
    .innerJoin(customers, eq(customers.id, deals.customerId))
    .where(and(newDeal, within(deals.createdAt, span)))
    .groupBy(customers.source)
    .orderBy(desc(count()), customers.source);

/** Closed deals by whoever holds the customer in sales */
const sellers = (span: Span) =>
  db
    .select({
      id: users.id,
      name: max(users.name),
      won: howMany(eq(deals.column, "won")),
      lost: howMany(eq(deals.column, "lost")),
      value: sql`coalesce(sum(${deals.value}) filter (where ${eq(deals.column, "won")}), 0)`.mapWith(Number),
    })
    .from(deals)
    .innerJoin(customerOwners, and(eq(customerOwners.customerId, deals.customerId), eq(customerOwners.slot, "sales")))
    .innerJoin(users, eq(users.id, customerOwners.userId))
    .where(and(newDeal, inArray(deals.column, ["won", "lost"]), within(deals.closedAt, span)))
    .groupBy(users.id)
    .orderBy(desc(sql`5`), desc(sql`3`));

export async function companyFigures(actor: Actor, span: Span & { before: Span }, today = cairoDay()) {
  assertCan(actor, "company.read");
  const { before } = span;
  const [recurring, now, then, came, names, why, from, by] = await Promise.all([
    recurringOn([span.to, before.to]),
    Promise.all([money(span), sales(span), renewals(span, today)]),
    Promise.all([money(before), sales(before), renewals(before, today)]),
    funnel(span),
    gone(span, today),
    reasons(span),
    sources(span),
    sellers(span),
  ]);
  return {
    recurring: { now: recurring(span.to), before: recurring(before.to) },
    money: { now: now[0], before: then[0] },
    sales: { now: now[1], before: then[1] },
    renewals: { now: now[2], before: then[2] },
    funnel: came,
    waits: await waits(span),
    gone: names,
    reasons: why,
    sources: from,
    sellers: by,
  };
}
export type CompanyFigures = Awaited<ReturnType<typeof companyFigures>>;

/** The last twelve months side by side, for the chart and for Excel */
export async function companyMonths(actor: Actor, today = cairoDay()) {
  assertCan(actor, "company.read");
  const spans = lastMonths(today).map((from) => ({ from, to: earlierDay(addDays(addMonths(from, 1), -1), today) }));
  const whole = { from: spans[0]?.from ?? today, to: today };
  const month = (column: SQL | typeof deals.closedAt | typeof instalments.receivedAt) =>
    sql<string>`to_char(${column} at time zone 'Africa/Cairo', 'YYYY-MM-01')`;
  const [recurring, paid, won, over] = await Promise.all([
    recurringOn(spans.map((s) => s.to)),
    db
      .select({ month: month(instalments.receivedAt), amount: sumOf(instalments.amount) })
      .from(instalments)
      .where(within(instalments.receivedAt, whole))
      .groupBy(sql`1`),
    db
      .select({ month: month(deals.closedAt), value: sumOf(deals.value), count: count() })
      .from(deals)
      .where(and(newDeal, eq(deals.column, "won"), within(deals.closedAt, whole)))
      .groupBy(sql`1`),
    db
      .select({
        month: sql<string>`to_char(${subscriptions.endsOn}, 'YYYY-MM-01')`,
        ended: count(),
        renewed: howMany(eq(subscriptions.renewal, "renewed")),
      })
      .from(subscriptions)
      .where(ended(whole, today))
      .groupBy(sql`1`),
  ]);
  return spans.map(({ from, to }) => {
    const deal = won.find((r) => r.month === from);
    const terms = over.find((r) => r.month === from);
    return {
      month: from,
      recurring: recurring(to).amount,
      subscribers: recurring(to).customers,
      received: paid.find((r) => r.month === from)?.amount ?? 0,
      won: deal?.count ?? 0,
      wonValue: deal?.value ?? 0,
      ended: terms?.ended ?? 0,
      renewed: terms?.renewed ?? 0,
    };
  });
}
export type CompanyMonth = Awaited<ReturnType<typeof companyMonths>>[number];
