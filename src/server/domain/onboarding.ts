import { and, asc, count, desc, eq, gte, isNull, or, sql } from "drizzle-orm";
import type { Stage } from "@/lib/labels";
import { requirements } from "@/lib/plural";
import { type Actor, can, standsFor } from "@/lib/policy";
import { db, type Tx } from "../db";
import {
  branches,
  customerOwners,
  customers,
  deals,
  onboardingRequirements,
  onboardings,
  plans,
  requirementTemplates,
  userFunctions,
  users,
} from "../db/schema";
import { DomainError } from "../errors";
import { recordEvent } from "../events/record";
import { changeCustomer, currentDeal, currentTerm, customerScope, moveTo } from "./customers";

/** Closed cards leave a board after this many days, unless asked for. */
export const CLOSED_FOR_DAYS = 30;
export const closedSince = () => new Date(Date.now() - CLOSED_FOR_DAYS * 86_400_000);

export async function onboardingBoard(actor: Actor, { all }: { all: boolean }) {
  const deal = db
    .select({ plan: plans.name, wonAt: deals.closedAt })
    .from(deals)
    .leftJoin(plans, eq(plans.id, deals.planId))
    .where(eq(deals.customerId, customers.id))
    .orderBy(desc(deals.createdAt))
    .limit(1)
    .as("deal");
  const needs = db
    .select({
      total: count().as("total"),
      missing: sql`count(*) filter (where ${onboardingRequirements.receivedAt} is null)`.mapWith(Number).as("missing"),
    })
    .from(onboardingRequirements)
    .where(eq(onboardingRequirements.onboardingId, onboardings.id))
    .as("needs");
  const rows = await db
    .select({
      id: customers.id,
      name: customers.name,
      stage: customers.stage,
      column: onboardings.column,
      waitingFor: onboardings.waitingFor,
      since: customers.stageSince,
      completedAt: onboardings.completedAt,
      plan: deal.plan,
      total: needs.total,
      missing: needs.missing,
      branches: db.$count(branches, eq(branches.customerId, customers.id)),
      owner: { id: users.id, name: users.name },
      accountManagerId: sql<
        string | null
      >`(select ${customerOwners.userId} from ${customerOwners} where ${customerOwners.customerId} = ${customers.id} and ${customerOwners.slot} = 'account_manager')`,
    })
    .from(onboardings)
    .innerJoin(customers, eq(customers.id, onboardings.customerId))
    .leftJoinLateral(deal, sql`true`)
    .leftJoinLateral(needs, sql`true`)
    .leftJoin(customerOwners, and(eq(customerOwners.customerId, customers.id), eq(customerOwners.slot, "onboarding")))
    .leftJoin(users, eq(users.id, customerOwners.userId))
    .where(
      and(
        await customerScope(actor),
        all ? undefined : or(isNull(onboardings.completedAt), gte(onboardings.completedAt, closedSince())),
      ),
    )
    // The longest wait first, the latest finished first.
    .orderBy(sql`${onboardings.completedAt} desc nulls first`, asc(onboardings.createdAt), asc(customers.id));
  const leads = actor.level === "gm" || actor.level === "dept_manager";
  const claims = can(actor, "slot.claim", { slot: "onboarding" });
  const people = standsFor(actor);
  const holds = (id: string | null | undefined) => Boolean(id && people.includes(id));
  return rows.map(({ accountManagerId, ...row }) => ({
    ...row,
    /** A hint for the buttons. The change itself is checked again. */
    manage: leads || holds(row.owner?.id) || holds(accountManagerId),
    claimable: claims && !row.owner && row.column !== "complete",
  }));
}
export type OnboardingCard = Awaited<ReturnType<typeof onboardingBoard>>[number];

/** The checklist, with what concerns the whole customer before the branches. The caller has checked access. */
export const checklist = (customerId: string) =>
  db
    .select({
      id: onboardingRequirements.id,
      label: onboardingRequirements.label,
      branch: { id: branches.id, name: branches.name },
      receivedAt: onboardingRequirements.receivedAt,
      receivedBy: users.name,
    })
    .from(onboardingRequirements)
    .innerJoin(onboardings, eq(onboardings.id, onboardingRequirements.onboardingId))
    .leftJoin(branches, eq(branches.id, onboardingRequirements.branchId))
    .leftJoin(users, eq(users.id, onboardingRequirements.receivedBy))
    .leftJoin(requirementTemplates, eq(requirementTemplates.id, onboardingRequirements.templateId))
    .where(eq(onboardings.customerId, customerId))
    .orderBy(
      sql`${branches.createdAt} asc nulls first`,
      sql`${branches.name} asc nulls first`,
      sql`${requirementTemplates.sort} asc nulls last`,
      asc(onboardingRequirements.createdAt),
    );
export type Requirement = Awaited<ReturnType<typeof checklist>>[number];

const templates = (tx: Tx) =>
  tx
    .select()
    .from(requirementTemplates)
    .where(eq(requirementTemplates.active, true))
    .orderBy(asc(requirementTemplates.sort));

/** BR-03: called in the transaction that wins the deal. */
export async function openOnboarding(tx: Tx, customerId: string) {
  const [onboarding] = await tx.insert(onboardings).values({ customerId }).returning();
  if (!onboarding) throw new Error("Insert returned nothing.");
  const places = await tx.select().from(branches).where(eq(branches.customerId, customerId));
  const wanted = (await templates(tx)).flatMap((t) =>
    (t.perBranch ? places.map((b) => b.id) : [null]).map((branchId) => ({
      onboardingId: onboarding.id,
      templateId: t.id,
      branchId,
      label: t.name,
    })),
  );
  if (wanted.length) await tx.insert(onboardingRequirements).values(wanted);
}

/** A branch that turns up while onboarding is running needs the same things as the others. */
export async function requireForBranch(tx: Tx, branch: typeof branches.$inferSelect) {
  const [onboarding] = await tx.select().from(onboardings).where(eq(onboardings.customerId, branch.customerId));
  if (!onboarding || onboarding.completedAt) return;
  const wanted = (await templates(tx)).filter((t) => t.perBranch);
  if (!wanted.length) return;
  await tx
    .insert(onboardingRequirements)
    .values(wanted.map((t) => ({ onboardingId: onboarding.id, templateId: t.id, branchId: branch.id, label: t.name })));
}

type Onboarding = typeof onboardings.$inferSelect;
const changeOnboarding = (
  actor: Actor,
  customerId: string,
  run: (tx: Tx, onboarding: Onboarding) => Promise<void>,
  permission: "onboarding.manage" | "customer.assign" = "onboarding.manage",
) =>
  changeCustomer(actor, customerId, permission, async (tx) => {
    const [onboarding] = await tx.select().from(onboardings).where(eq(onboardings.customerId, customerId));
    if (!onboarding) throw new DomainError("التجهيز بيبدأ بعد ما الصفقة تتكسب.");
    await run(tx, onboarding);
  });

const COMPLETE = "التجهيز اكتمل خلاص، والعميل انتقل للتشغيل.";
function mustBeRunning({ column }: Onboarding) {
  if (column === "awaiting_pickup") throw new DomainError("لازم حد يستلم العميل الأول.");
  if (column === "complete") throw new DomainError(COMPLETE);
}

export const waitForCustomer = (actor: Actor, { customerId, waitingFor }: { customerId: string; waitingFor: string }) =>
  changeOnboarding(actor, customerId, async (tx, onboarding) => {
    mustBeRunning(onboarding);
    await tx
      .update(onboardings)
      .set({ column: "awaiting_customer", waitingFor })
      .where(eq(onboardings.id, onboarding.id));
    await recordEvent(tx, { type: "onboarding.waiting", actorId: actor.id, customerId, data: { for: waitingFor } });
  });

export const resumeOnboarding = (actor: Actor, customerId: string) =>
  changeOnboarding(actor, customerId, async (tx, onboarding) => {
    mustBeRunning(onboarding);
    if (onboarding.column === "in_progress") return;
    await tx
      .update(onboardings)
      .set({ column: "in_progress", waitingFor: null })
      .where(eq(onboardings.id, onboarding.id));
    await recordEvent(tx, { type: "onboarding.resumed", actorId: actor.id, customerId, data: {} });
  });

/** BR-04: only with everything received. The customer moves on in the same step. Returns the stage it moved to. */
export async function completeOnboarding(actor: Actor, customerId: string) {
  let stage: Stage = "operations";
  await changeOnboarding(actor, customerId, async (tx, onboarding) => {
    mustBeRunning(onboarding);
    const missing = await tx.$count(
      onboardingRequirements,
      and(eq(onboardingRequirements.onboardingId, onboarding.id), isNull(onboardingRequirements.receivedAt)),
    );
    if (missing) throw new DomainError(`مينفعش يكتمل: لسه ناقص ${requirements(missing)}.`);
    const deal = await currentDeal(tx, customerId);
    const plan = deal?.planId ? await tx.query.plans.findFirst({ where: eq(plans.id, deal.planId) }) : null;
    const now = new Date();
    await tx
      .update(onboardings)
      .set({ column: "complete", waitingFor: null, completedAt: now })
      .where(eq(onboardings.id, onboarding.id));
    const oneTime = plan?.months === null;
    // BR-06: the clock may have started while onboarding was still going on.
    const running = Boolean((await currentTerm(tx, customerId))?.lockedAt);
    stage = oneTime ? "one_time" : running ? "subscription" : "operations";
    await moveTo(tx, customerId, stage);
    await recordEvent(tx, { type: "onboarding.completed", actorId: actor.id, customerId, data: {} });
    if (!oneTime) await keepAsAccountManager(tx, actor, customerId);
  });
  return stage;
}

/** Whoever prepared the customer and also manages accounts simply stays. Otherwise the slot waits to be claimed. */
async function keepAsAccountManager(tx: Tx, actor: Actor, customerId: string) {
  const [clerk] = await tx
    .select({ id: users.id, name: users.name })
    .from(customerOwners)
    .innerJoin(users, and(eq(users.id, customerOwners.userId), eq(users.status, "active")))
    .innerJoin(userFunctions, and(eq(userFunctions.userId, users.id), eq(userFunctions.function, "account_mgmt")))
    .where(and(eq(customerOwners.customerId, customerId), eq(customerOwners.slot, "onboarding")));
  if (!clerk) return;
  const kept = await tx
    .insert(customerOwners)
    .values({ customerId, slot: "account_manager", userId: clerk.id, assignedBy: actor.id })
    .onConflictDoNothing()
    .returning();
  if (!kept.length) return;
  const data = { slot: "account_manager" as const, userId: clerk.id, name: clerk.name };
  await recordEvent(tx, { type: "customer.assigned", actorId: actor.id, customerId, data });
}

async function findRequirement(tx: Tx, onboardingId: string, id: string) {
  const [found] = await tx
    .select({ requirement: onboardingRequirements, branch: branches.name })
    .from(onboardingRequirements)
    .leftJoin(branches, eq(branches.id, onboardingRequirements.branchId))
    .where(and(eq(onboardingRequirements.onboardingId, onboardingId), eq(onboardingRequirements.id, id)));
  if (!found) throw new DomainError("المتطلب ده مش موجود.");
  return { ...found.requirement, data: { label: found.requirement.label, branch: found.branch } };
}

export const receiveRequirement = (actor: Actor, input: { customerId: string; id: string; received: boolean }) =>
  changeOnboarding(actor, input.customerId, async (tx, onboarding) => {
    const { customerId, id, received } = input;
    const requirement = await findRequirement(tx, onboarding.id, id);
    if (Boolean(requirement.receivedAt) === received) return;
    if (!received && onboarding.completedAt) throw new DomainError(COMPLETE);
    await tx
      .update(onboardingRequirements)
      .set(received ? { receivedAt: new Date(), receivedBy: actor.id } : { receivedAt: null, receivedBy: null })
      .where(eq(onboardingRequirements.id, id));
    const type = received ? "requirement.received" : "requirement.reverted";
    await recordEvent(tx, { type, actorId: actor.id, customerId, data: requirement.data });
  });

/** Allowed after completion too: operations may find out later that something is missing. */
export const addRequirement = (actor: Actor, input: { customerId: string; branchId: string | null; label: string }) =>
  changeOnboarding(actor, input.customerId, async (tx, onboarding) => {
    const { customerId, branchId, label } = input;
    const [branch] = branchId
      ? await tx
          .select()
          .from(branches)
          .where(and(eq(branches.id, branchId), eq(branches.customerId, customerId)))
      : [];
    if (branchId && !branch) throw new DomainError("الفرع ده مش موجود.");
    await tx.insert(onboardingRequirements).values({ onboardingId: onboarding.id, branchId, label });
    const data = { label, branch: branch?.name ?? null };
    await recordEvent(tx, { type: "requirement.added", actorId: actor.id, customerId, data });
  });

/** A manager's decision, or anyone in a hurry could get around BR-04. */
export const dropRequirement = (actor: Actor, { customerId, id }: { customerId: string; id: string }) =>
  changeOnboarding(
    actor,
    customerId,
    async (tx, onboarding) => {
      const { data } = await findRequirement(tx, onboarding.id, id);
      await tx.delete(onboardingRequirements).where(eq(onboardingRequirements.id, id));
      await recordEvent(tx, { type: "requirement.dropped", actorId: actor.id, customerId, data });
    },
    "customer.assign",
  );
