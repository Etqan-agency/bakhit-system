import { and, asc, desc, eq, exists, gte, inArray, lte, ne, or, sql } from "drizzle-orm";
import { addDays, addMonths, cairoDay, earlierDay, laterDay, monthOf } from "@/lib/dates";
import { daysBetween } from "@/lib/journey";
import { WORKING } from "@/lib/labels";
import { type Actor, standsFor } from "@/lib/policy";
import { db, type Tx } from "../db";
import { customerOwners, customers, monthlyReports, subscriptions, users } from "../db/schema";
import { DomainError } from "../errors";
import { recordEvent } from "../events/record";
import { canRead } from "./customer-file";
import { changeCustomer, customerScope } from "./customers";
import { notify } from "./notices";

/** A term that covered only the last few days of a month has nothing to report yet. */
const LEAST_DAYS = 7;
/** The worker may have been off on the 1st, so it may still catch up on these days of the month. */
const OPEN_UNTIL = 3;

/** On the 1st: one empty report about the month before, for every subscription that was running in it. */
export async function openReports(today = cairoDay()) {
  if (Number(today.slice(8)) > OPEN_UNTIL) return { opened: 0 };
  const period = addMonths(monthOf(today), -1);
  const last = addDays(monthOf(today), -1);
  const terms = await db
    .select({
      customerId: subscriptions.customerId,
      startsOn: subscriptions.startsOn,
      endsOn: subscriptions.endsOn,
    })
    .from(subscriptions)
    .innerJoin(customers, eq(customers.id, subscriptions.customerId))
    .where(
      and(inArray(customers.stage, WORKING), lte(subscriptions.startsOn, last), gte(subscriptions.endsOn, period)),
    );
  const covered = new Map<string, number>();
  for (const { customerId, startsOn, endsOn } of terms) {
    if (!startsOn || !endsOn) continue;
    const from = laterDay(startsOn, period);
    const to = earlierDay(endsOn, last);
    covered.set(customerId, (covered.get(customerId) ?? 0) + daysBetween(from, to) + 1);
  }
  const due = [...covered].filter(([, days]) => days >= LEAST_DAYS).map(([customerId]) => ({ customerId, period }));
  if (!due.length) return { opened: 0 };
  const opened = await db.insert(monthlyReports).values(due).onConflictDoNothing().returning();
  return { opened: opened.length };
}

const heldBy = (actor: Actor, slot: "operations" | "account_manager") =>
  sql<boolean>`${exists(
    db
      .select({ one: sql`1` })
      .from(customerOwners)
      .where(
        and(
          eq(customerOwners.customerId, customers.id),
          eq(customerOwners.slot, slot),
          inArray(customerOwners.userId, standsFor(actor)),
        ),
      ),
  )}`;

function pick(actor: Actor) {
  const leads = actor.level === "gm" || actor.level === "dept_manager";
  return db
    .select({
      id: monthlyReports.id,
      period: monthlyReports.period,
      status: monthlyReports.status,
      returnNote: monthlyReports.returnNote,
      sentAt: monthlyReports.sentAt,
      writer: users.name,
      customer: { id: customers.id, name: customers.name },
      /** Hints for the buttons. The change itself is checked again. */
      writes: leads ? sql<boolean>`true` : heldBy(actor, "operations"),
      reviews: leads ? sql<boolean>`true` : heldBy(actor, "account_manager"),
    })
    .from(monthlyReports)
    .innerJoin(customers, eq(customers.id, monthlyReports.customerId))
    .leftJoin(users, eq(users.id, monthlyReports.writtenBy));
}

/** The road of every report the actor has a part in: all unfinished ones, and what was sent lately. */
export async function reportsDesk(actor: Actor) {
  const mine = or(heldBy(actor, "operations"), heldBy(actor, "account_manager"));
  return pick(actor)
    .where(
      and(
        await customerScope(actor),
        actor.level === "employee" ? mine : undefined,
        or(ne(monthlyReports.status, "sent"), gte(monthlyReports.period, addMonths(monthOf(cairoDay()), -2))),
      ),
    )
    .orderBy(desc(monthlyReports.period), asc(customers.name));
}
export type ReportRow = Awaited<ReturnType<typeof reportsDesk>>[number];

/** The caller has checked access. */
export const reportsOf = (actor: Actor, customerId: string) =>
  pick(actor).where(eq(monthlyReports.customerId, customerId)).orderBy(desc(monthlyReports.period)).limit(24);

export async function readReport(actor: Actor, id: string) {
  const report = await db.query.monthlyReports.findFirst({ where: eq(monthlyReports.id, id) });
  if (!report || !(await canRead(actor, report.customerId))) return null;
  const { performance, workDone, recommendations } = report;
  return { performance: performance ?? "", workDone: workDone ?? "", recommendations: recommendations ?? "" };
}

type Report = typeof monthlyReports.$inferSelect;
type ReportRef = { customerId: string; id: string };
export type ReportText = { performance: string; workDone: string; recommendations: string };
const change = (
  actor: Actor,
  { customerId, id }: ReportRef,
  permission: "operations.work" | "account.manage",
  from: Report["status"][],
  run: (tx: Tx, report: Report) => Promise<void>,
) =>
  changeCustomer(actor, customerId, permission, async (tx) => {
    const [report] = await tx
      .select()
      .from(monthlyReports)
      .where(and(eq(monthlyReports.customerId, customerId), eq(monthlyReports.id, id)));
    if (!report) throw new DomainError("التقرير ده مش موجود.");
    if (report.status === "sent") throw new DomainError("التقرير اتبعت للعميل خلاص.");
    if (!from.includes(report.status)) {
      throw new DomainError(
        report.status === "not_started" ? "التشغيل لسه ما خلّصش كتابة التقرير." : "التقرير دلوقتي عند مدير الحساب.",
      );
    }
    await run(tx, report);
  });

const ownerOf = async (tx: Tx, customerId: string, slot: "operations" | "account_manager") =>
  (
    await tx
      .select()
      .from(customerOwners)
      .where(and(eq(customerOwners.customerId, customerId), eq(customerOwners.slot, slot)))
  )[0]?.userId;

const mustBeComplete = ({ performance, workDone }: ReportText) => {
  if (!performance || !workDone) throw new DomainError("اكتب الأداء والأعمال اللي اتنفذت الأول.");
};

/** Operations writes. `finished` hands it to the account manager, otherwise it stays a draft. */
export const writeReport = (
  actor: Actor,
  { customerId, id, finished, ...text }: ReportRef & ReportText & { finished: boolean },
) =>
  change(actor, { customerId, id }, "operations.work", ["not_started"], async (tx, report) => {
    if (finished) mustBeComplete(text);
    await tx
      .update(monthlyReports)
      .set({
        ...text,
        writtenBy: actor.id,
        updatedAt: new Date(),
        ...(finished && { status: "ready", returnNote: null }),
      })
      .where(eq(monthlyReports.id, id));
    if (!finished) return;
    const { period } = report;
    await recordEvent(tx, { type: "report.ready", actorId: actor.id, customerId, data: { period } });
    const told = [await ownerOf(tx, customerId, "account_manager")];
    await notify(tx, actor, told, { type: "report.ready", customerId, data: { by: actor.name, period } });
  });

/** The account manager reviews, and says when it went out. The system itself sends nothing to a customer. */
export const reviewReport = (
  actor: Actor,
  { customerId, id, sent, ...text }: ReportRef & ReportText & { sent: boolean },
) =>
  change(actor, { customerId, id }, "account.manage", ["ready", "in_review"], async (tx, report) => {
    mustBeComplete(text);
    await tx
      .update(monthlyReports)
      .set({
        ...text,
        reviewedBy: actor.id,
        updatedAt: new Date(),
        ...(sent ? { status: "sent", sentAt: new Date() } : { status: "in_review" }),
      })
      .where(eq(monthlyReports.id, id));
    if (sent) {
      const data = { period: report.period };
      await recordEvent(tx, { type: "report.sent", actorId: actor.id, customerId, data });
    }
  });

export const returnReport = (actor: Actor, { customerId, id, note }: ReportRef & { note: string }) =>
  change(actor, { customerId, id }, "account.manage", ["ready", "in_review"], async (tx, { period }) => {
    await tx
      .update(monthlyReports)
      .set({ status: "not_started", returnNote: note, updatedAt: new Date() })
      .where(eq(monthlyReports.id, id));
    await recordEvent(tx, { type: "report.returned", actorId: actor.id, customerId, data: { period, note } });
    const told = [await ownerOf(tx, customerId, "operations")];
    await notify(tx, actor, told, { type: "report.returned", customerId, data: { by: actor.name, period, note } });
  });
