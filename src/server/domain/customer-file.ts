import { and, asc, count, desc, eq, isNull, sql } from "drizzle-orm";
import { cairoDay } from "@/lib/dates";
import { describeEvent } from "@/lib/events";
import { daysBetween, fileGaps, isExpired, nextStep, urgency } from "@/lib/journey";
import { ACTIVITY, type ActivityType, isOver, RESPONSIBLE, SLOT, type Slot } from "@/lib/labels";
import { storedLead } from "@/lib/lead";
import { type Actor, can } from "@/lib/policy";
import { db } from "../db";
import {
  activities,
  branches,
  contacts,
  customerOwners,
  customerServices,
  customers,
  deals,
  employeeNotes,
  events,
  files,
  instalments,
  issues,
  onboardingRequirements,
  onboardings,
  plans,
  reminders,
  rooms,
  services,
  subscriptions,
  tasks,
  users,
  webLeads,
} from "../db/schema";
import { DomainError } from "../errors";
import { recordEvent } from "../events/record";
import { announce } from "../live";
import { changeCustomer, currentDeal, customerAbilities, customerScope, unsolved } from "./customers";
import { requireForBranch } from "./onboarding";
import { followUpAfter } from "./settings";

export async function canRead(actor: Actor, customerId: string) {
  const found = await db
    .select({ id: customers.id })
    .from(customers)
    .where(and(eq(customers.id, customerId), await customerScope(actor)));
  return found.length > 0;
}

/** Everything the file and the quick view show, or null when it does not exist or is not the actor's to see. */
export async function customerFile(actor: Actor, customerId: string) {
  if (!(await canRead(actor, customerId))) return null;
  const of = { customerId };
  const [
    customer,
    people,
    owners,
    places,
    offered,
    chosen,
    [deal],
    [subscription],
    [onboarding],
    [work],
    [trouble],
    notes,
    [request],
    [room],
    reminding,
    quietDays,
    agreed,
  ] = await Promise.all([
    db.query.customers.findFirst({ where: eq(customers.id, customerId) }),
    db
      .select()
      .from(contacts)
      .where(eq(contacts.customerId, of.customerId))
      .orderBy(desc(contacts.isPrimary), asc(contacts.createdAt)),
    db
      .select({ slot: customerOwners.slot, id: users.id, name: users.name, departmentId: users.departmentId })
      .from(customerOwners)
      .innerJoin(users, eq(users.id, customerOwners.userId))
      .where(eq(customerOwners.customerId, customerId)),
    db
      .select()
      .from(branches)
      .where(eq(branches.customerId, customerId))
      .orderBy(asc(branches.createdAt), asc(branches.name)),
    db.select().from(services).orderBy(asc(services.sort)),
    db.select().from(customerServices).where(eq(customerServices.customerId, customerId)),
    db
      .select({ deal: deals, plan: plans.name })
      .from(deals)
      .leftJoin(plans, eq(plans.id, deals.planId))
      .where(eq(deals.customerId, customerId))
      .orderBy(desc(deals.createdAt))
      .limit(1),
    db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.customerId, customerId))
      .orderBy(desc(subscriptions.createdAt))
      .limit(1),
    db
      .select({
        column: onboardings.column,
        waitingFor: onboardings.waitingFor,
        total: count(onboardingRequirements.id),
        missing: count(
          sql`case when ${onboardingRequirements.receivedAt} is null then ${onboardingRequirements.id} end`,
        ),
      })
      .from(onboardings)
      .leftJoin(onboardingRequirements, eq(onboardingRequirements.onboardingId, onboardings.id))
      .where(eq(onboardings.customerId, customerId))
      .groupBy(onboardings.id),
    db
      .select({
        open: count(),
        late: sql`count(*) filter (where ${tasks.dueOn} < ${cairoDay()}::date)`.mapWith(Number),
      })
      .from(tasks)
      .where(and(eq(tasks.customerId, customerId), isNull(tasks.doneAt))),
    db
      .select({
        open: count(),
        unclaimed: sql`count(*) filter (where ${issues.specialistId} is null)`.mapWith(Number),
      })
      .from(issues)
      .where(and(eq(issues.customerId, customerId), unsolved)),
    db
      .select({
        id: employeeNotes.id,
        body: employeeNotes.body,
        at: employeeNotes.createdAt,
        kind: employeeNotes.kind,
        reply: employeeNotes.reply,
        doneAt: employeeNotes.repliedAt,
        to: users.name,
      })
      .from(employeeNotes)
      .innerJoin(users, eq(users.id, employeeNotes.toUserId))
      .where(eq(employeeNotes.customerId, customerId))
      .orderBy(desc(employeeNotes.createdAt))
      .limit(5),
    db.select().from(webLeads).where(eq(webLeads.customerId, customerId)).orderBy(desc(webLeads.receivedAt)).limit(1),
    db.select({ id: rooms.id }).from(rooms).where(eq(rooms.customerId, customerId)),
    db
      .select({ id: reminders.id, at: reminders.remindAt, note: reminders.note })
      .from(reminders)
      .where(and(eq(reminders.customerId, customerId), eq(reminders.userId, actor.id), isNull(reminders.doneAt)))
      .orderBy(asc(reminders.remindAt)),
    followUpAfter(),
    db
      .select({ dealId: instalments.dealId, amount: instalments.amount, dueOn: instalments.dueOn })
      .from(instalments)
      .innerJoin(deals, eq(deals.id, instalments.dealId))
      .where(eq(deals.customerId, customerId))
      .orderBy(asc(instalments.seq)),
  ]);
  if (!customer) return null;
  const on = new Set(chosen.map((c) => c.serviceId));
  const responsible = RESPONSIBLE[customer.stage];
  const abilities = await customerAbilities(actor, customer, owners);
  const expired = isExpired(subscription);
  const openWork = { tasks: work ?? { open: 0, late: 0 }, issues: trouble ?? { open: 0, unclaimed: 0 } };
  const primary = people.find((p) => p.isPrimary) ?? people[0] ?? null;
  return {
    id: customer.id,
    name: customer.name,
    stage: customer.stage,
    source: customer.source,
    stageSince: customer.stageSince,
    contacts: people,
    primary,
    branches: places,
    services: offered
      .filter((s) => s.active || on.has(s.id))
      .map((s) => ({ id: s.id, name: s.name, on: on.has(s.id) })),
    slots: (Object.keys(SLOT) as Slot[]).flatMap((slot) => {
      const owner = owners.find((o) => o.slot === slot) ?? null;
      // A specialist is there for as long as there is an issue.
      if (slot === "technical" && !owner && !openWork.issues.open) return [];
      return {
        slot,
        owner: owner && { id: owner.id, name: owner.name },
        claimable:
          !owner &&
          can(actor, "slot.claim", { slot }) &&
          !isOver(slot, customer.stage) &&
          !(slot === "operations" && expired),
      };
    }),
    expired,
    ...openWork,
    deal: deal
      ? {
          ...deal.deal,
          plan: deal.plan,
          // Also for the manager who corrects the deal: they start from what was agreed.
          payments:
            abilities.payments || (abilities.assign && deal.deal.column === "won" && customer.stage === "onboarding")
              ? agreed.filter((p) => p.dealId === deal.deal.id).map(({ amount, dueOn }) => ({ amount, dueOn }))
              : [],
        }
      : null,
    daysLeft: subscription?.endsOn ? daysBetween(cairoDay(), subscription.endsOn) : null,
    urgency: subscription ? urgency(subscription) : ("calm" as const),
    term: subscription ?? null,
    onboarding: onboarding ?? null,
    request: request ? { ...storedLead.parse(request.payload), at: request.receivedAt } : null,
    notes,
    roomId: room?.id ?? null,
    /** the actor's own, nobody else sees them */
    reminders: reminding,
    abilities,
    nextStep: nextStep({
      stage: customer.stage,
      hasResponsible: owners.some((o) => o.slot === responsible),
      deal: deal?.deal ?? null,
      onboarding: onboarding ?? null,
      ...openWork,
      expired,
      startsOn: subscription?.startsOn ?? null,
      endsOn: subscription?.endsOn ?? null,
      renewal: subscription?.renewal ?? "none",
      followUpAfter: quietDays,
    }),
    gaps: fileGaps({
      phone: Boolean(primary?.phone),
      services: on.size,
      branches: places.length,
      won: deal?.deal.column === "won",
      receipt: Boolean(deal?.deal.receiptFileId),
    }),
  };
}
export type CustomerFile = NonNullable<Awaited<ReturnType<typeof customerFile>>>;

/** The Full Story: history and logged updates in one line of time, newest first. The caller has checked access. */
export async function customerStory(customerId: string, limit: number) {
  const [changes, updates] = await Promise.all([
    db
      .select({ id: events.id, at: events.at, type: events.type, data: events.data, actor: users.name })
      .from(events)
      .leftJoin(users, eq(users.id, events.actorId))
      .where(eq(events.customerId, customerId))
      .orderBy(desc(events.at))
      .limit(limit),
    db
      .select({ id: activities.id, at: activities.at, type: activities.type, body: activities.body, actor: users.name })
      .from(activities)
      .leftJoin(users, eq(users.id, activities.actorId))
      .where(eq(activities.customerId, customerId))
      .orderBy(desc(activities.at))
      .limit(limit),
  ]);
  return (
    [
      ...changes.map((e) => ({
        id: e.id,
        at: e.at,
        actor: e.actor,
        title: describeEvent(e.type, e.data),
        body: null,
        update: false,
        first: e.type === "customer.created",
      })),
      ...updates.map((a) => ({
        id: a.id,
        at: a.at,
        actor: a.actor,
        title: ACTIVITY[a.type],
        body: a.body,
        update: true,
        first: false,
      })),
    ]
      // What one change wrote has one time. A customer exists before anything can happen to them.
      .sort((a, b) => b.at.getTime() - a.at.getTime() || Number(a.first) - Number(b.first))
      .slice(0, limit)
  );
}
export type StoryEntry = Awaited<ReturnType<typeof customerStory>>[number];

/** A note or an internal review is not talking to the customer, so neither resets the follow-up clock. */
const REACHES_CUSTOMER: ActivityType[] = ["call", "meeting", "offer_sent", "follow_up"];

export async function logUpdate(actor: Actor, input: { customerId: string; type: ActivityType; body: string }) {
  await changeCustomer(actor, input.customerId, "customer.update", async (tx) => {
    const deal = await currentDeal(tx, input.customerId);
    // It has no event of its own, so whoever has the file open is told here.
    await announce(tx, { k: "change" });
    await tx.insert(activities).values({ ...input, dealId: deal?.id, actorId: actor.id });
    if (deal && REACHES_CUSTOMER.includes(input.type)) {
      // The first real contact is what turns a new lead into a deal being followed up.
      const first = deal.column === "new";
      await tx
        .update(deals)
        .set({ lastContactAt: new Date(), needsFollowUp: false, ...(first && { column: "follow_up" }) })
        .where(eq(deals.id, deal.id));
      if (first) {
        await recordEvent(tx, { type: "deal.follow_up", actorId: actor.id, customerId: input.customerId, data: {} });
      }
    }
  });
}

export async function renameCustomer(actor: Actor, { customerId, name }: { customerId: string; name: string }) {
  await changeCustomer(actor, customerId, "customer.update", async (tx, customer) => {
    if (customer.name === name) return;
    await tx.update(customers).set({ name, updatedAt: new Date() }).where(eq(customers.id, customerId));
    await recordEvent(tx, {
      type: "customer.renamed",
      actorId: actor.id,
      customerId,
      data: { from: customer.name, to: name },
    });
  });
}

/** Only what the person changed, so two people with the same window open do not undo each other's work. */
const changed = <T extends object>(details: T, was: T | undefined) =>
  Object.fromEntries(Object.entries(details).filter(([key, v]) => !was || was[key as keyof T] !== v)) as Partial<T>;

type ContactDetails = {
  name: string;
  title: string | null;
  phone: string | null;
  email: string | null;
  isPrimary: boolean;
};
/** `was`: what the window opened with */
type ContactInput = ContactDetails & { customerId: string; id?: string; was?: ContactDetails };
export async function saveContact(actor: Actor, { customerId, id, was, ...input }: ContactInput) {
  await changeCustomer(actor, customerId, "customer.update", async (tx) => {
    const mine = eq(contacts.customerId, customerId);
    const current = await tx.select().from(contacts).where(mine);
    const before = current.find((c) => c.id === id);
    if (id && !before) throw new DomainError("جهة الاتصال دي اتشالت.");
    const { isPrimary, ...details } = { ...input, ...before, ...changed(input, was) };
    // There is always exactly one primary contact: the first one, until another takes over.
    const primary = isPrimary || current.every((c) => c.id === id || !c.isPrimary);
    if (primary) await tx.update(contacts).set({ isPrimary: false }).where(mine);
    if (id) {
      await tx
        .update(contacts)
        .set({ ...details, isPrimary: primary })
        .where(and(mine, eq(contacts.id, id)));
    } else {
      await tx.insert(contacts).values({ customerId, ...details, isPrimary: primary });
    }
    const type = id ? "contact.updated" : "contact.added";
    await recordEvent(tx, { type, actorId: actor.id, customerId, data: { name: details.name } });
  });
}

export async function removeContact(actor: Actor, { customerId, id }: { customerId: string; id: string }) {
  await changeCustomer(actor, customerId, "customer.update", async (tx) => {
    const [contact] = await tx
      .select()
      .from(contacts)
      .where(and(eq(contacts.customerId, customerId), eq(contacts.id, id)));
    if (!contact) return;
    if (contact.isPrimary) throw new DomainError("دي جهة الاتصال الأساسية. خلّي حد تاني أساسي الأول.");
    await tx.delete(contacts).where(eq(contacts.id, id));
    await recordEvent(tx, { type: "contact.removed", actorId: actor.id, customerId, data: { name: contact.name } });
  });
}

type BranchDetails = { name: string; city: string | null; mapsUrl: string | null };
type BranchInput = BranchDetails & { customerId: string; id?: string; was?: BranchDetails };
export async function saveBranch(actor: Actor, { customerId, id, was, ...details }: BranchInput) {
  await changeCustomer(actor, customerId, "customer.update", async (tx) => {
    if (id) {
      const updated = await tx
        .update(branches)
        // The id as it is, so there is something to write also when nothing changed.
        .set({ id, ...changed(details, was) })
        .where(and(eq(branches.customerId, customerId), eq(branches.id, id)))
        .returning();
      if (!updated.length) throw new DomainError("الفرع ده مش موجود.");
    } else {
      const [branch] = await tx
        .insert(branches)
        .values({ customerId, ...details })
        .returning();
      if (branch) await requireForBranch(tx, branch);
    }
    const type = id ? "branch.updated" : "branch.added";
    await recordEvent(tx, { type, actorId: actor.id, customerId, data: { name: details.name } });
  });
}

export async function removeBranch(actor: Actor, { customerId, id }: { customerId: string; id: string }) {
  await changeCustomer(actor, customerId, "customer.update", async (tx) => {
    const mine = and(eq(branches.customerId, customerId), eq(branches.id, id));
    const [branch] = await tx.select().from(branches).where(mine);
    if (!branch) return;
    const deal = await currentDeal(tx, customerId);
    if (deal?.column === "won") throw new DomainError("الصفقة اتكسبت على الفرع ده، فمينفعش يتشال. تقدر تعدّل بياناته.");
    await tx.delete(branches).where(mine);
    await recordEvent(tx, { type: "branch.removed", actorId: actor.id, customerId, data: { name: branch.name } });
  });
}

export async function toggleService(actor: Actor, input: { customerId: string; serviceId: string; on: boolean }) {
  const { customerId, serviceId, on } = input;
  await changeCustomer(actor, customerId, "customer.update", async (tx) => {
    const [service] = await tx.select().from(services).where(eq(services.id, serviceId));
    if (!service) throw new DomainError("الخدمة دي مش موجودة.");
    if (on && !service.active) throw new DomainError(`خدمة «${service.name}» اتوقفت، فمش هينفع تتضاف.`);
    const changed = on
      ? await tx.insert(customerServices).values({ customerId, serviceId }).onConflictDoNothing().returning()
      : await tx
          .delete(customerServices)
          .where(and(eq(customerServices.customerId, customerId), eq(customerServices.serviceId, serviceId)))
          .returning();
    if (!changed.length) return;
    const type = on ? "service.added" : "service.removed";
    await recordEvent(tx, { type, actorId: actor.id, customerId, data: { name: service.name } });
  });
}

export const customerFiles = (customerId: string) =>
  db
    .select({ id: files.id, name: files.name, mime: files.mime, size: files.size, at: files.createdAt, by: users.name })
    .from(files)
    .innerJoin(users, eq(users.id, files.uploadedBy))
    .where(eq(files.customerId, customerId))
    .orderBy(desc(files.createdAt));
