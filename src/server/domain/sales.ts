import { and, asc, count, desc, eq, exists, gte, inArray, or, sql } from "drizzle-orm";
import { cairoDay } from "@/lib/dates";
import { daysBetween } from "@/lib/journey";
import { type Payment, paymentsProblem } from "@/lib/payments";
import { branches as countBranches } from "@/lib/plural";
import type { Actor } from "@/lib/policy";
import { db, type Tx } from "../db";
import {
  activities,
  branches,
  customerOwners,
  customerServices,
  customers,
  deals,
  instalments,
  lostReasons,
  plans,
  services,
  subscriptions,
  users,
} from "../db/schema";
import { DomainError } from "../errors";
import { recordEvent } from "../events/record";
import { changeCustomer, currentDeal, customerScope } from "./customers";
import { mustShow, type Upload, withUpload } from "./files";
import { closedSince, openOnboarding } from "./onboarding";

export async function salesBoard(actor: Actor, { owner, all }: { owner?: string; all: boolean }) {
  const deal = db
    .select({
      column: deals.column,
      planId: deals.planId,
      plan: plans.name,
      value: deals.value,
      branchesCount: deals.branchesCount,
      lastContactAt: deals.lastContactAt,
      needsFollowUp: deals.needsFollowUp,
      createdAt: deals.createdAt,
      closedAt: deals.closedAt,
      lostReason: sql<string | null>`${lostReasons.name}`.as("lost_reason"),
    })
    .from(deals)
    .leftJoin(plans, eq(plans.id, deals.planId))
    .leftJoin(lostReasons, eq(lostReasons.id, deals.lostReasonId))
    .where(and(eq(deals.customerId, customers.id), eq(deals.isRenewal, false)))
    .orderBy(desc(deals.createdAt))
    .limit(1)
    .as("deal");
  const latest = db
    .select({ type: activities.type, body: activities.body })
    .from(activities)
    .where(eq(activities.customerId, customers.id))
    .orderBy(desc(activities.at))
    .limit(1)
    .as("latest");
  return (
    db
      .select({
        id: customers.id,
        name: customers.name,
        stage: customers.stage,
        source: customers.source,
        branches: db.$count(branches, eq(branches.customerId, customers.id)),
        services: sql<
          string[]
        >`array(select ${services.name} from ${customerServices} join ${services} on ${services.id} = ${customerServices.serviceId} where ${customerServices.customerId} = ${customers.id} order by ${services.sort})`,
        owner: { id: users.id, name: users.name },
        deal: {
          column: deal.column,
          planId: deal.planId,
          plan: deal.plan,
          value: deal.value,
          branchesCount: deal.branchesCount,
          lastContactAt: deal.lastContactAt,
          needsFollowUp: deal.needsFollowUp,
          createdAt: deal.createdAt,
          closedAt: deal.closedAt,
          lostReason: deal.lostReason,
        },
        latest: { type: latest.type, body: latest.body },
      })
      .from(customers)
      .innerJoinLateral(deal, sql`true`)
      .leftJoinLateral(latest, sql`true`)
      .leftJoin(customerOwners, and(eq(customerOwners.customerId, customers.id), eq(customerOwners.slot, "sales")))
      .leftJoin(users, eq(users.id, customerOwners.userId))
      .where(
        and(
          await customerScope(actor),
          owner ? eq(customerOwners.userId, owner) : undefined,
          all ? undefined : or(inArray(deal.column, ["new", "follow_up"]), gte(deal.closedAt, closedSince())),
        ),
      )
      // Closed: the latest first. Open: whoever has waited longest first.
      .orderBy(
        sql`${deal.closedAt} desc nulls first`,
        desc(deal.needsFollowUp),
        sql`coalesce(${deal.lastContactAt}, ${deal.createdAt}) asc`,
        asc(customers.id),
      )
  );
}
export type SalesCard = Awaited<ReturnType<typeof salesBoard>>[number];

/** Colleagues who hold at least one deal the actor can see, for the filter. */
export async function salesOwners(actor: Actor) {
  if (actor.level === "employee") return [];
  return db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(
      exists(
        db
          .select({ one: sql`1` })
          .from(customerOwners)
          .innerJoin(customers, eq(customers.id, customerOwners.customerId))
          .where(
            and(eq(customerOwners.userId, users.id), eq(customerOwners.slot, "sales"), await customerScope(actor)),
          ),
      ),
    )
    .orderBy(asc(users.name));
}

/** The choices in the deal dialogs */
export async function dealChoices() {
  const [offered, reasons] = await Promise.all([
    db
      .select({ id: plans.id, name: plans.name, months: plans.months })
      .from(plans)
      .where(eq(plans.active, true))
      .orderBy(asc(plans.sort)),
    db
      .select({ id: lostReasons.id, name: lostReasons.name })
      .from(lostReasons)
      .where(eq(lostReasons.active, true))
      .orderBy(asc(lostReasons.sort)),
  ]);
  return { plans: offered, reasons };
}
export type DealChoices = Awaited<ReturnType<typeof dealChoices>>;

type Deal = NonNullable<Awaited<ReturnType<typeof currentDeal>>>;
async function theDeal(tx: Tx, customerId: string): Promise<Deal> {
  const deal = await currentDeal(tx, customerId);
  if (!deal) throw new DomainError("مفيش صفقة للعميل ده.");
  return deal;
}
async function openDeal(tx: Tx, customerId: string) {
  const deal = await theDeal(tx, customerId);
  if (deal.column === "won") throw new DomainError("الصفقة دي اتكسبت خلاص، والعميل بقى في التجهيز.");
  if (deal.column === "lost") throw new DomainError("الصفقة مقفولة. رجّعها للمتابعة الأول.");
  return deal;
}
/** One that was switched off, maybe while the window was open, is only for whoever already has it (`agreed`). */
export async function thePlan(tx: Tx, planId: string, agreed: string | null = null) {
  const plan = await tx.query.plans.findFirst({ where: eq(plans.id, planId) });
  if (!plan) throw new DomainError("الخطة دي مش موجودة.");
  if (!plan.active && planId !== agreed) throw new DomainError(`خطة «${plan.name}» اتوقفت. اختار خطة تانية.`);
  return plan;
}

/** To "following up", from a new lead or from a lost deal (BR-02). */
export const followUp = (actor: Actor, customerId: string) =>
  changeCustomer(actor, customerId, "customer.update", async (tx) => {
    const deal = await theDeal(tx, customerId);
    if (deal.column === "follow_up") return;
    if (deal.column === "won") throw new DomainError("الصفقة الرابحة ما بترجعش: العميل بقى في التجهيز.");
    await reopen(tx, deal, actor.id);
  });

/** Shared with the website: a lost customer who asks again is back in play. */
export async function reopen(tx: Tx, deal: Deal, actorId: string | null) {
  await tx
    .update(deals)
    .set({ column: "follow_up", lostReasonId: null, lostNote: null, closedAt: null })
    .where(eq(deals.id, deal.id));
  const type = deal.column === "lost" ? "deal.reopened" : "deal.follow_up";
  await recordEvent(tx, { type, actorId, customerId: deal.customerId, data: {} });
  // Lost customers stay with whoever left. Back in play they need somebody who can get in, so the manager sees them.
  const [seller] = await tx
    .select({ id: users.id, name: users.name, status: users.status })
    .from(customerOwners)
    .innerJoin(users, eq(users.id, customerOwners.userId))
    .where(and(eq(customerOwners.customerId, deal.customerId), eq(customerOwners.slot, "sales")));
  if (!seller || seller.status === "active") return;
  await tx
    .delete(customerOwners)
    .where(and(eq(customerOwners.customerId, deal.customerId), eq(customerOwners.slot, "sales")));
  const data = { slot: "sales" as const, name: seller.name };
  await recordEvent(tx, { type: "customer.released", actorId: null, customerId: deal.customerId, data });
}

export type Lost = { customerId: string; reasonId: string; note: string | null };
/** BR-02 */
export const loseDeal = (actor: Actor, { customerId, reasonId, note }: Lost) =>
  changeCustomer(actor, customerId, "customer.update", async (tx) => {
    const deal = await openDeal(tx, customerId);
    const reason = await tx.query.lostReasons.findFirst({ where: eq(lostReasons.id, reasonId) });
    if (!reason) throw new DomainError("اختار سبب الخسارة.");
    if (!reason.active) throw new DomainError(`سبب «${reason.name}» اتوقف. اختار سبب تاني.`);
    await tx
      .update(deals)
      .set({ column: "lost", lostReasonId: reason.id, lostNote: note, needsFollowUp: false, closedAt: new Date() })
      .where(eq(deals.id, deal.id));
    const data = { reason: note ? `${reason.name} (${note})` : reason.name };
    await recordEvent(tx, { type: "deal.lost", actorId: actor.id, customerId, data });
  });

export type Offer = { customerId: string; planId: string | null; value: number | null };
/** What is on the table while the deal is still open */
export const changeOffer = (actor: Actor, { customerId, planId, value }: Offer) =>
  changeCustomer(actor, customerId, "customer.update", async (tx) => {
    const deal = await openDeal(tx, customerId);
    if (deal.planId === planId && deal.value === value) return;
    if (value !== null && value <= 0) throw new DomainError("اكتب قيمة أكبر من صفر، أو سيبها فاضية لحد ما تتحدد.");
    const plan = planId ? await thePlan(tx, planId, deal.planId) : null;
    await tx.update(deals).set({ planId, value }).where(eq(deals.id, deal.id));
    const data = { plan: plan?.name ?? null, value };
    await recordEvent(tx, { type: "deal.offer_changed", actorId: actor.id, customerId, data });
  });

export type Terms = { customerId: string; planId: string; value: number; paidOn: string; payments: Payment[] };
export function checkTerms({ value, paidOn, payments }: Terms) {
  if (value <= 0) throw new DomainError("اكتب قيمة الصفقة.");
  const ago = daysBetween(paidOn, cairoDay());
  if (ago < 0) throw new DomainError("تاريخ الدفع لسه ما جاش.");
  if (ago > 365) throw new DomainError("تاريخ الدفع قديم زيادة. راجعه.");
  const problem = paymentsProblem(value, paidOn, payments);
  if (problem) throw new DomainError(problem);
}
export const planPayments = (tx: Tx, dealId: string, payments: Payment[]) =>
  tx.insert(instalments).values(payments.map((p, i) => ({ dealId, seq: i + 1, ...p })));
/** The payment plan and the subscription both follow from the terms, so they are always written together. */
async function applyTerms(tx: Tx, dealId: string, months: number | null, terms: Terms) {
  const { customerId, planId, value, paidOn, payments } = terms;
  await planPayments(tx, dealId, payments);
  // BR-06: it gets its dates, and its lock, 14 days after the payment.
  if (months !== null) await tx.insert(subscriptions).values({ customerId, planId, value, paidOn });
}

export type Won = Terms & { branchesCount: number };
/** BR-01 and BR-03: plan, value, receipt and branches, or nothing. Onboarding opens in the same transaction. */
export async function winDeal(actor: Actor, input: Won, receipt: Upload) {
  checkTerms(input);
  mustShow(receipt);
  const { customerId, planId, value, paidOn, branchesCount } = input;
  await withUpload(actor, customerId, receipt, async (tx, file) => {
    const deal = await openDeal(tx, customerId);
    const plan = await thePlan(tx, planId);
    const known = await tx.$count(branches, eq(branches.customerId, customerId));
    if (branchesCount < known) {
      throw new DomainError(`العميل متسجّل له ${countBranches(known)}. شيل الفروع اللي مش في الصفقة الأول.`);
    }
    // Every branch has its own checklist, so the ones without details yet get a name to be corrected later.
    const unnamed = Array.from({ length: branchesCount - known }, (_, i) => ({
      customerId,
      name: `فرع ${known + i + 1}`,
    }));
    if (unnamed.length) await tx.insert(branches).values(unnamed);

    const now = new Date();
    await tx
      .update(deals)
      .set({
        column: "won",
        planId,
        value,
        branchesCount,
        paidOn,
        receiptFileId: file.id,
        needsFollowUp: false,
        closedAt: now,
      })
      .where(eq(deals.id, deal.id));
    await applyTerms(tx, deal.id, plan.months, input);
    await tx
      .update(customers)
      .set({ stage: "onboarding", stageSince: now, updatedAt: now })
      .where(eq(customers.id, customerId));
    await openOnboarding(tx, customerId);
    await recordEvent(tx, { type: "deal.won", actorId: actor.id, customerId, data: { value, plan: plan.name } });
  });
}

/** A typing mistake in a won deal: a manager's decision, while nothing has been built on it yet. */
export async function correctDeal(actor: Actor, input: Terms) {
  checkTerms(input);
  const { customerId, planId, value, paidOn } = input;
  await changeCustomer(actor, customerId, "customer.assign", async (tx, customer) => {
    const deal = await theDeal(tx, customerId);
    if (deal.column !== "won") throw new DomainError("التصحيح للصفقات الرابحة بس.");
    if (customer.stage !== "onboarding") throw new DomainError("العميل خلّص التجهيز، فالصفقة مينفعش تتغيّر.");
    const [paid] = await tx
      .select({ n: count(instalments.receivedAt) })
      .from(instalments)
      .where(eq(instalments.dealId, deal.id));
    if (paid?.n) throw new DomainError("فيه دفعة اتأكد استلامها، فالصفقة مينفعش تتغيّر.");
    const [running] = await tx.select().from(subscriptions).where(eq(subscriptions.customerId, customerId));
    if (running?.lockedAt) throw new DomainError("الاشتراك بدأ واتقفل، فالصفقة مينفعش تتغيّر.");
    const plan = await thePlan(tx, planId, deal.planId);
    const old = deal.planId ? await thePlan(tx, deal.planId, deal.planId) : null;
    await tx.delete(instalments).where(eq(instalments.dealId, deal.id));
    await tx.delete(subscriptions).where(eq(subscriptions.customerId, customerId));
    await tx.update(deals).set({ planId, value, paidOn }).where(eq(deals.id, deal.id));
    await applyTerms(tx, deal.id, plan.months, input);
    const data = { before: { plan: old?.name ?? "", value: deal.value ?? 0 }, after: { plan: plan.name, value } };
    await recordEvent(tx, { type: "deal.corrected", actorId: actor.id, customerId, data });
  });
}
