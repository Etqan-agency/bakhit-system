import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lte,
  ne,
  notExists,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { type AnyPgColumn, alias } from "drizzle-orm/pg-core";
import { addDays, cairoDay, formatDay, formatMonth, startOf, weekOf } from "@/lib/dates";
import { daysBetween, daysSince, isDue, isExpired, urgency } from "@/lib/journey";
import { ISSUE, ISSUE_STATUS, type JobFunction, type Slot, WORKING } from "@/lib/labels";
import { formatPounds } from "@/lib/money";
import { applicants as countApplicants, customers as countCustomers, days, requirements } from "@/lib/plural";
import { type Actor, can, standsFor } from "@/lib/policy";
import { byRank, MISSING, QUEUE, RANK, sinceDays, suggested, type Work } from "@/lib/work";
import { db } from "../db";
import {
  activities,
  customerOwners,
  customers,
  deals,
  employeeNotes,
  events,
  instalments,
  issues,
  monthlyReports,
  onboardingRequirements,
  onboardings,
  reminders,
  snoozes,
  subscriptions,
  tasks,
  users,
} from "../db/schema";
import { customerScope, unsolved } from "./customers";
import { awayToday, standInsToday } from "./leaves";
import { listApplicants } from "./people";
import { followUpAfter } from "./settings";
import { type Vacancy, vacancies } from "./share";

/** Somebody who was reminded of a payment, or asked about a renewal, gets some days to answer. */
const PAYMENT_REST_DAYS = 3;
const RENEWAL_REST_DAYS = 7;
const MOST = 100;
export const MORNING = "morning";

type Item = Omit<Work, "key" | "instead"> & { holder?: string | null };

const slotOf = (slot: Slot, ids: string[]) =>
  and(eq(customerOwners.customerId, customers.id), eq(customerOwners.slot, slot), inArray(customerOwners.userId, ids));
const about = { id: customers.id, name: customers.name };

async function taskWork(ids: string[], today: string): Promise<Item[]> {
  const rows = await db
    .select({ id: tasks.id, title: tasks.title, dueOn: tasks.dueOn, holder: tasks.assigneeId, customer: about })
    .from(tasks)
    .innerJoin(customers, eq(customers.id, tasks.customerId))
    .where(
      and(
        inArray(tasks.assigneeId, ids),
        isNull(tasks.doneAt),
        inArray(customers.stage, WORKING),
        or(isNull(tasks.dueOn), lte(tasks.dueOn, today)),
      ),
    )
    .orderBy(sql`${tasks.dueOn} asc nulls last`)
    .limit(MOST);
  return rows.map(({ dueOn, ...t }) => {
    const late = dueOn && daysBetween(dueOn, today);
    return {
      ...t,
      kind: "task" as const,
      why: late === null ? "من غير موعد" : late ? `متأخرة ${days(late)}` : "موعدها النهارده",
      tip: late ? "خلّصها دلوقتي، أو غيّر موعدها لو العميل عارف." : "خلّصها وعلّم عليها، وهتتسجّل في ملف العميل.",
      href: `/customers/${t.customer.id}?tab=tasks`,
      rank: RANK.task(late as number | null),
    };
  });
}

async function issueWork(ids: string[]): Promise<Item[]> {
  const rows = await db
    .select({
      id: issues.id,
      title: issues.title,
      type: issues.type,
      status: issues.status,
      at: issues.createdAt,
      holder: issues.specialistId,
      customer: about,
    })
    .from(issues)
    .innerJoin(customers, eq(customers.id, issues.customerId))
    .where(and(inArray(issues.specialistId, ids), unsolved))
    .orderBy(asc(issues.createdAt))
    .limit(MOST);
  return rows.map(({ type, at, ...i }) => ({
    ...i,
    kind: "issue" as const,
    why: `${ISSUE[type]} · ${ISSUE_STATUS[i.status]} · ${sinceDays(daysSince(at))}`,
    tip:
      type === "suspension"
        ? "نشاط العميل مش ظاهر للناس طول ما الحساب متعلّق. ابدأ بيها قبل أي حاجة."
        : "أول ما تتحل، التشغيل ومدير الحساب هيعرفوا لوحدهم.",
    href: `/customers/${i.customer.id}?tab=issues`,
    rank: RANK.issue(type, i.status),
  }));
}

async function dealWork(ids: string[]): Promise<Item[]> {
  const deal = db
    .select({
      column: deals.column,
      lastContactAt: deals.lastContactAt,
      needsFollowUp: deals.needsFollowUp,
      createdAt: deals.createdAt,
    })
    .from(deals)
    .where(eq(deals.customerId, customers.id))
    .orderBy(desc(deals.createdAt))
    .limit(1)
    .as("deal");
  const [rows, after] = await Promise.all([
    db
      .select({
        customer: about,
        holder: customerOwners.userId,
        deal: {
          column: deal.column,
          lastContactAt: deal.lastContactAt,
          needsFollowUp: deal.needsFollowUp,
          createdAt: deal.createdAt,
        },
      })
      .from(customers)
      .innerJoin(customerOwners, slotOf("sales", ids))
      .innerJoinLateral(deal, sql`true`)
      .where(and(eq(customers.stage, "sales"), inArray(deal.column, ["new", "follow_up"])))
      .limit(500),
    followUpAfter(),
  ]);
  return rows
    .filter(({ deal }) => (deal.column === "new" && !deal.lastContactAt) || isDue(deal, undefined, after))
    .map(({ customer, holder, deal }) => {
      const quiet = daysSince(deal.lastContactAt ?? deal.createdAt);
      const contacted = deal.lastContactAt !== null;
      return {
        kind: "deal" as const,
        id: customer.id,
        title: contacted ? "كلّمه تاني" : "كلّمه لأول مرة",
        why: contacted ? `آخر تواصل ${sinceDays(quiet)}` : `عميل جديد ${sinceDays(quiet)}`,
        tip: contacted
          ? "مكالمة قصيرة تعرف منها رأيه، وسجّلها في سطر."
          : "أول مكالمة بتفرق. كلّمه النهارده وسجّل التواصل.",
        customer,
        holder,
        href: `/customers/${customer.id}`,
        rank: RANK.deal(contacted, quiet),
      };
    });
}

async function renewalWork(ids: string[], today: string): Promise<Item[]> {
  const term = db
    .select({
      startsOn: subscriptions.startsOn,
      endsOn: subscriptions.endsOn,
      renewal: subscriptions.renewal,
      renewalAt: subscriptions.renewalAt,
    })
    .from(subscriptions)
    .where(eq(subscriptions.customerId, customers.id))
    .orderBy(desc(subscriptions.createdAt))
    .limit(1)
    .as("term");
  const rows = await db
    .select({
      customer: about,
      holder: customerOwners.userId,
      term: { startsOn: term.startsOn, endsOn: term.endsOn, renewal: term.renewal, renewalAt: term.renewalAt },
    })
    .from(customers)
    .innerJoin(customerOwners, slotOf("account_manager", ids))
    .innerJoinLateral(term, sql`true`)
    .where(inArray(customers.stage, ["operations", "subscription"]))
    .limit(500);
  return rows.flatMap(({ customer, holder, term }): Item[] => {
    const { startsOn, endsOn, renewal, renewalAt } = term;
    if (!startsOn || !endsOn || startsOn > today || renewal === "refused" || renewal === "renewed") return [];
    if (urgency({ startsOn, endsOn }, today) === "calm" && !isExpired(term)) return [];
    const asked = renewal === "followed_up" && renewalAt ? daysSince(renewalAt) : null;
    if (asked !== null && asked < RENEWAL_REST_DAYS) return [];
    const left = daysBetween(today, endsOn);
    return [
      {
        kind: "renewal",
        id: customer.id,
        title: left < 0 ? "اشتراكه خلص ولسه ما اتجددش" : "كلّمه على التجديد",
        why: `${left < 0 ? `خلص من ${days(-left)}` : left ? `فاضل ${days(left)}` : "بيخلص النهارده"}${asked === null ? "" : `، وكلّمته من ${days(asked)}`}`,
        tip:
          left < 0
            ? "التشغيل واقف عنده لحد ما يجدد. اتفق معاه، أو سجّل إنه رفض."
            : "وريه نتايج آخر تقرير، واسأله عن المدة الجاية.",
        customer,
        holder,
        href: `/customers/${customer.id}?tab=subscription`,
        rank: RANK.renewal(left),
      },
    ];
  });
}

async function paymentWork(actor: Actor, ids: string[], today: string): Promise<Item[]> {
  // The account manager talks to the customer. Before there is one, it is still the seller.
  const owner = alias(customerOwners, "manager_slot");
  const noManager = notExists(
    db
      .select({ one: sql`1` })
      .from(owner)
      .where(and(eq(owner.customerId, customers.id), eq(owner.slot, "account_manager"))),
  );
  const follows = or(eq(customerOwners.slot, "account_manager"), and(eq(customerOwners.slot, "sales"), noManager));
  const everyone = actor.functions.includes("collections");
  const rows = await db
    .select({
      id: instalments.id,
      amount: instalments.amount,
      dueOn: instalments.dueOn,
      remindedAt: instalments.remindedAt,
      holder: customerOwners.userId,
      customer: about,
    })
    .from(instalments)
    .innerJoin(deals, eq(deals.id, instalments.dealId))
    .innerJoin(customers, eq(customers.id, deals.customerId))
    .leftJoin(customerOwners, and(eq(customerOwners.customerId, customers.id), follows))
    .where(
      and(
        isNull(instalments.receivedAt),
        lte(instalments.dueOn, today),
        or(isNull(instalments.remindedAt), lte(instalments.remindedAt, startOf(addDays(today, 1 - PAYMENT_REST_DAYS)))),
        everyone ? undefined : inArray(customerOwners.userId, ids),
      ),
    )
    .orderBy(asc(instalments.dueOn))
    .limit(MOST);
  return rows.map(({ amount, dueOn, remindedAt, holder, ...p }) => {
    const late = daysBetween(dueOn, today);
    return {
      ...p,
      holder: everyone ? null : holder,
      kind: "payment" as const,
      title: `فكّره بدفعة ${formatPounds(amount)} ج.م`,
      why: `${late ? `متأخرة ${days(late)}` : "موعدها النهارده"}${remindedAt ? `، وآخر تذكير ${sinceDays(daysSince(remindedAt))}` : ""}`,
      tip: "كلّمه أو ابعتله رسالة، وعلّم «تم التذكير» عشان زمايلك يعرفوا.",
      href: "/collections",
      rank: RANK.payment(late),
    };
  });
}

async function onboardingWork(ids: string[]): Promise<Item[]> {
  const rows = await db
    .select({
      customer: about,
      holder: customerOwners.userId,
      waitingFor: onboardings.waitingFor,
      since: onboardings.createdAt,
      missing: db.$count(
        onboardingRequirements,
        and(eq(onboardingRequirements.onboardingId, onboardings.id), isNull(onboardingRequirements.receivedAt)),
      ),
    })
    .from(onboardings)
    .innerJoin(customers, eq(customers.id, onboardings.customerId))
    .innerJoin(customerOwners, slotOf("onboarding", ids))
    .where(inArray(onboardings.column, ["in_progress", "awaiting_customer"]))
    .limit(MOST);
  return rows.map(({ customer, holder, waitingFor, since, missing }) => ({
    kind: "onboarding" as const,
    id: customer.id,
    title: missing ? `اجمع ${requirements(missing)}` : "كل المتطلبات وصلت، اقفل التجهيز",
    why: `${waitingFor ? `مستنيين منه: ${waitingFor}` : "قيد التجهيز"} · ${sinceDays(daysSince(since))}`,
    tip: missing ? "كلّم العميل واطلب الناقص مرة واحدة، وعلّم على كل حاجة توصل." : "أول ما تقفله هيوصل للتشغيل على طول.",
    customer,
    holder,
    href: `/customers/${customer.id}?tab=onboarding`,
    rank: RANK.onboarding(missing, daysSince(since)),
  }));
}

async function reportWork(ids: string[], today: string): Promise<Item[]> {
  const rows = await db
    .select({
      id: monthlyReports.id,
      period: monthlyReports.period,
      status: monthlyReports.status,
      returnNote: monthlyReports.returnNote,
      holder: customerOwners.userId,
      customer: about,
    })
    .from(monthlyReports)
    .innerJoin(customers, eq(customers.id, monthlyReports.customerId))
    .innerJoin(
      customerOwners,
      and(
        eq(customerOwners.customerId, customers.id),
        inArray(customerOwners.userId, ids),
        or(
          and(eq(monthlyReports.status, "not_started"), eq(customerOwners.slot, "operations")),
          and(inArray(monthlyReports.status, ["ready", "in_review"]), eq(customerOwners.slot, "account_manager")),
        ),
      ),
    )
    .orderBy(asc(monthlyReports.period))
    .limit(MOST);
  return rows.map(({ period, status, returnNote, ...r }) => {
    const review = status !== "not_started";
    return {
      ...r,
      kind: "report" as const,
      title: `${review ? "راجع" : "اكتب"} تقرير ${formatMonth(period)}`,
      why:
        returnNote && !review ? `رجعلك: ${returnNote}` : review ? "التشغيل كتبه ومستني مراجعتك" : "مدير الحساب مستنيه",
      tip: review ? "راجعه، انسخه للعميل، وسجّل إنه اتبعت." : "الأداء، اللي اتعمل، والتوصيات. تلات فقرات قصيرة كفاية.",
      href: `/customers/${r.customer.id}?tab=subscription`,
      rank: RANK.report(review, Number(today.slice(8))),
    };
  });
}

function vacancyWork({ slot, customers: free, by }: Vacancy): Item {
  const longest = Math.max(...free.map((c) => c.waited));
  const sharing = by === "sharing";
  return {
    kind: sharing ? "unowned" : "waiting",
    id: slot,
    title: `${countCustomers(free.length)} ${MISSING[slot]}`,
    why: `${free
      .slice(0, 3)
      .map((c) => c.name)
      .join("، ")}${free.length > 3 ? ` و${free.length - 3} كمان` : ""} · أقدمهم ${sinceDays(longest)}`,
    tip: sharing
      ? "وزّعهم حسب الحمل، واللي في إجازة مش هيدخل."
      : "استلم اللي تقدر عليه. أول واحد يستلم العميل بيبقى معاه.",
    customer: null,
    href: QUEUE[slot],
    slot,
    rank: sharing ? RANK.unowned(longest) : RANK.waiting(longest),
  };
}

/**
 * Everything there is to do today, the first thing first. It is read from the customers themselves, so nothing
 * has to be ticked off twice: what was done is no longer here.
 */
export async function dayOf(actor: Actor) {
  const today = cairoDay();
  const ids = standsFor(actor);
  const approves = actor.level === "gm" || actor.level === "dept_manager";
  const [free, applicants, standIns, away, put, ...own] = await Promise.all([
    vacancies(actor),
    approves ? listApplicants(actor) : [],
    standInsToday(),
    actor.level === "employee" ? [] : awayToday(),
    db
      .select({ key: snoozes.itemKey })
      .from(snoozes)
      .where(and(eq(snoozes.userId, actor.id), gt(snoozes.until, sql`now()`))),
    taskWork(ids, today),
    issueWork(ids),
    dealWork(ids),
    renewalWork(ids, today),
    paymentWork(actor, ids, today),
    onboardingWork(ids),
    reportWork(ids, today),
  ]);
  const snoozed = new Set(put.map((s) => s.key));
  const colleague = new Map(standIns.map((s) => [s.userId, s.name]));
  const items: Item[] = [...free.map(vacancyWork), ...own.flat()];
  const asking = applicants.filter((a) => can(actor, "user.approve", a));
  if (asking.length) {
    items.push({
      kind: "applicants",
      id: "all",
      title: countApplicants(asking.length),
      why: asking.map((a) => a.name).join("، "),
      tip: "مش هيقدروا يدخلوا غير لما توافق وتحدد القسم والوظيفة.",
      customer: null,
      href: "/team/members",
      rank: RANK.applicants,
    });
  }
  const all = items
    .map(
      ({ holder, ...w }): Work => ({
        ...w,
        key: `${w.kind}:${w.id}`,
        instead: holder && holder !== actor.id ? (colleague.get(holder) ?? null) : null,
      }),
    )
    .sort(byRank);
  const work = all.filter((w) => !snoozed.has(w.key));
  const names = away.length
    ? await db
        .select({ name: users.name })
        .from(users)
        .where(
          and(
            inArray(
              users.id,
              away.map((a) => a.userId),
            ),
            actor.level === "gm" ? undefined : eq(users.departmentId, actor.departmentId ?? actor.id),
            ne(users.id, actor.id),
          ),
        )
    : [];
  return {
    work,
    now: suggested(work, snoozed),
    /** put off for later, so not on the list */
    later: all.length - work.length,
    free,
    morning: !snoozed.has(MORNING),
    away: names.map((n) => n.name),
    covering: standIns
      .filter((s) => s.substituteId === actor.id)
      .map((s) => ({ name: s.name, until: formatDay(new Date(s.endsOn)) })),
    done: await doneToday(actor, startOf(today)),
  };
}
export type Day = Awaited<ReturnType<typeof dayOf>>;

/** Steps that finish something. Opening a page or renaming a customer is not on this list. */
const STEPS = [
  "customer.assigned",
  "customer.claimed",
  "deal.won",
  "deal.lost",
  "onboarding.completed",
  "requirement.received",
  "payment.confirmed",
  "payment.reminded",
  "renewal.followed_up",
  "renewal.refused",
  "renewal.done",
  "report.ready",
  "report.sent",
  "user.approved",
];
async function doneToday(actor: Actor, from: Date): Promise<number> {
  const me = actor.id;
  const counts = await Promise.all([
    db.$count(tasks, and(eq(tasks.doneBy, me), gte(tasks.doneAt, from))),
    db.$count(issues, and(eq(issues.specialistId, me), gte(issues.solvedAt, from))),
    db.$count(employeeNotes, and(eq(employeeNotes.toUserId, me), gte(employeeNotes.repliedAt, from))),
    db.$count(reminders, and(eq(reminders.userId, me), gte(reminders.doneAt, from))),
    db
      // The same step twice on one customer is one thing done.
      .select({ n: sql`count(distinct (${events.type}, ${events.customerId}, ${events.data}))`.mapWith(Number) })
      .from(events)
      .where(and(eq(events.actorId, me), gte(events.at, from), inArray(events.type, STEPS)))
      .then(([r]) => r?.n ?? 0),
    db
      .select({ n: sql`count(distinct ${activities.customerId})`.mapWith(Number) })
      .from(activities)
      .where(and(eq(activities.actorId, me), gte(activities.at, from), ne(activities.type, "note")))
      .then(([r]) => r?.n ?? 0),
  ]);
  return counts.reduce((a, b) => a + b, 0);
}

export type Counter = "contacts" | "won" | "onboarded" | "tasks" | "issues" | "collected" | "reports" | "active";
const COUNTERS: Record<JobFunction, Counter[]> = {
  management: ["won", "tasks", "active"],
  sales: ["contacts", "won"],
  onboarding: ["onboarded", "active"],
  account_mgmt: ["active", "reports", "contacts"],
  operations: ["tasks", "issues", "active"],
  technical: ["issues", "tasks"],
  collections: ["collected", "contacts"],
};
const SHOWN = 3;
/** This week, from Sunday: of the person, of the department for whoever leads or watches it, or of the company. */
export async function weekOfWork(actor: Actor): Promise<{ key: Counter; value: number }[]> {
  const today = cairoDay();
  const from = startOf(weekOf(today));
  const by = (who: AnyPgColumn): SQL | undefined =>
    actor.level === "gm"
      ? undefined
      : actor.level === "employee" || !actor.departmentId
        ? eq(who, actor.id)
        : inArray(who, db.select({ id: users.id }).from(users).where(eq(users.departmentId, actor.departmentId)));
  const happened = (type: string) =>
    db.$count(events, and(eq(events.type, type), gte(events.at, from), by(events.actorId)));
  const tally: Record<Counter, () => PromiseLike<number>> = {
    contacts: () =>
      db.$count(activities, and(gte(activities.at, from), ne(activities.type, "note"), by(activities.actorId))),
    won: () => happened("deal.won"),
    onboarded: () => happened("onboarding.completed"),
    tasks: () => db.$count(tasks, and(gte(tasks.doneAt, from), by(tasks.doneBy))),
    issues: () => db.$count(issues, and(gte(issues.solvedAt, from), by(issues.specialistId))),
    collected: () => happened("payment.confirmed"),
    reports: () => happened("report.sent"),
    active: async () => {
      const running = db
        .select({ endsOn: subscriptions.endsOn })
        .from(subscriptions)
        .where(eq(subscriptions.customerId, customers.id))
        .orderBy(desc(subscriptions.createdAt))
        .limit(1)
        .as("running");
      const [row] = await db
        .select({ n: count() })
        .from(customers)
        .innerJoinLateral(running, sql`true`)
        .where(and(eq(customers.stage, "subscription"), gte(running.endsOn, today), await customerScope(actor)));
      return row?.n ?? 0;
    },
  };
  const wanted = [
    ...new Set([...actor.functions.flatMap((f) => COUNTERS[f]), "active", "contacts", "won"]),
  ] as Counter[];
  return Promise.all(wanted.slice(0, SHOWN).map(async (key) => ({ key, value: await tally[key]() })));
}
