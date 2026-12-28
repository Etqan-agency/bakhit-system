import { and, asc, count, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { cairoDay } from "@/lib/dates";
import { isExpired, urgency } from "@/lib/journey";
import { WORKING } from "@/lib/labels";
import { type Actor, can, standsFor } from "@/lib/policy";
import { db, type Tx } from "../db";
import {
  branches,
  customerOwners,
  customerServices,
  customers,
  issues,
  services,
  subscriptions,
  tasks,
  taskTemplates,
  users,
} from "../db/schema";
import { DomainError } from "../errors";
import { recordEvent } from "../events/record";
import { changeCustomer, currentTerm, customerScope, moveTo, mustBeCovered, unsolved } from "./customers";
import { stopTimersOn } from "./time";

/** Tasks and issues exist between the end of onboarding and the end of the work. */
export function mustBeWorking({ stage }: { stage: (typeof customers.$inferSelect)["stage"] }) {
  if (stage === "done") throw new DomainError("الشغل مع العميل ده اتقفل. المدير يقدر يرجّعه للتشغيل.");
  if (!WORKING.includes(stage)) throw new DomainError("التشغيل بيبدأ بعد ما التجهيز يكتمل.");
}

/** Everyone operations works for, split into what is mine, what is free and what colleagues hold. */
export async function operationsDesk(actor: Actor) {
  const term = db
    .select({ startsOn: subscriptions.startsOn, endsOn: subscriptions.endsOn, renewal: subscriptions.renewal })
    .from(subscriptions)
    .where(eq(subscriptions.customerId, customers.id))
    .orderBy(desc(subscriptions.createdAt))
    .limit(1)
    .as("term");
  const work = db
    .select({
      open: count().as("open"),
      late: sql`count(*) filter (where ${tasks.dueOn} < ${cairoDay()}::date)`.mapWith(Number).as("late"),
    })
    .from(tasks)
    .where(and(eq(tasks.customerId, customers.id), isNull(tasks.doneAt)))
    .as("work");
  const scope = await customerScope(actor);
  // Operations staff see who holds what across the team, for information. Opening a colleague's customer stays closed.
  const teammate = can(actor, "slot.claim", { slot: "operations" });
  const rows = await db
    .select({
      id: customers.id,
      name: customers.name,
      stage: customers.stage,
      since: customers.stageSince,
      services: sql<
        string[]
      >`array(select ${services.name} from ${customerServices} join ${services} on ${services.id} = ${customerServices.serviceId} where ${customerServices.customerId} = ${customers.id} order by ${services.sort})`,
      term: { startsOn: term.startsOn, endsOn: term.endsOn, renewal: term.renewal },
      open: work.open,
      late: work.late,
      issues: db.$count(issues, and(eq(issues.customerId, customers.id), unsolved)),
      owner: { id: users.id, name: users.name },
      readable: scope ? sql<boolean>`(${scope})` : sql<boolean>`true`,
    })
    .from(customers)
    .leftJoinLateral(term, sql`true`)
    .leftJoinLateral(work, sql`true`)
    .leftJoin(customerOwners, and(eq(customerOwners.customerId, customers.id), eq(customerOwners.slot, "operations")))
    .leftJoin(users, eq(users.id, customerOwners.userId))
    .where(and(inArray(customers.stage, WORKING), teammate ? or(scope, isNotNull(customerOwners.userId)) : scope))
    .orderBy(asc(customers.stageSince), asc(customers.id));
  const all = rows.map(({ term, ...row }) => ({
    ...row,
    endsOn: term?.endsOn ?? null,
    expired: isExpired(term),
    urgency: term ? urgency(term) : ("calm" as const),
  }));
  // BR-09: the clock is running on active subscriptions, so they come first. Expired ones wait for the renewal.
  const rank = (r: (typeof all)[number]) => (r.expired ? 2 : r.endsOn ? 0 : 1);
  const people = standsFor(actor);
  const mine = all.filter((r) => r.owner && people.includes(r.owner.id));
  const startable = mine.filter((r) => !r.expired);
  const places = await db
    .select({ id: branches.id, name: branches.name, customerId: branches.customerId })
    .from(branches)
    .where(
      inArray(
        branches.customerId,
        startable.map((r) => r.id),
      ),
    )
    .orderBy(asc(branches.createdAt), asc(branches.name));
  return {
    /** where a new task could go */
    targets: startable.map((r) => ({
      id: r.id,
      name: r.name,
      branches: places.filter((b) => b.customerId === r.id).map(({ id, name }) => ({ id, name })),
    })),
    mine: mine.sort((a, b) => b.late - a.late || b.open - a.open),
    queue: all.filter((r) => !r.owner).sort((a, b) => rank(a) - rank(b)),
    colleagues: all.filter((r) => r.owner && !people.includes(r.owner.id)),
  };
}
type Desk = Awaited<ReturnType<typeof operationsDesk>>;
export type OperationsRow = Desk["mine"][number];
export type TaskTarget = Desk["targets"][number];

export const myTasks = (actor: Actor) =>
  db
    .select({
      id: tasks.id,
      title: tasks.title,
      dueOn: tasks.dueOn,
      branch: branches.name,
      customer: { id: customers.id, name: customers.name },
    })
    .from(tasks)
    .innerJoin(customers, eq(customers.id, tasks.customerId))
    .leftJoin(branches, eq(branches.id, tasks.branchId))
    .where(and(inArray(tasks.assigneeId, standsFor(actor)), isNull(tasks.doneAt)))
    .orderBy(sql`${tasks.dueOn} asc nulls last`, asc(tasks.createdAt));
export type MyTask = Awaited<ReturnType<typeof myTasks>>[number];

/** The caller has checked access. Finished work is kept, but only the latest is shown. */
export async function tasksOf(customerId: string) {
  const pick = () =>
    db
      .select({
        id: tasks.id,
        title: tasks.title,
        dueOn: tasks.dueOn,
        doneAt: tasks.doneAt,
        doneBy: users.name,
        branch: branches.name,
      })
      .from(tasks)
      .leftJoin(branches, eq(branches.id, tasks.branchId))
      .leftJoin(users, eq(users.id, tasks.doneBy));
  const of = eq(tasks.customerId, customerId);
  const finished = and(of, isNotNull(tasks.doneAt));
  const [open, done, total] = await Promise.all([
    pick()
      .where(and(of, isNull(tasks.doneAt)))
      .orderBy(sql`${tasks.dueOn} asc nulls last`, asc(tasks.createdAt)),
    pick().where(finished).orderBy(desc(tasks.doneAt)).limit(20),
    db.$count(tasks, finished),
  ]);
  return { open, done, finished: total };
}
export type CustomerTasks = Awaited<ReturnType<typeof tasksOf>>;
export type Task = CustomerTasks["open"][number];

export const listTemplates = () =>
  db
    .select({ id: taskTemplates.id, name: taskTemplates.name })
    .from(taskTemplates)
    .where(eq(taskTemplates.active, true))
    .orderBy(asc(taskTemplates.sort));

export type NewTask = {
  customerId: string;
  templateId: string | null;
  title: string;
  branchId: string | null;
  dueOn: string | null;
};
/** It goes to whoever holds the customer in operations, or waits with the customer until someone does. */
export const addTask = (actor: Actor, { customerId, templateId, title, branchId, dueOn }: NewTask) =>
  changeCustomer(actor, customerId, "operations.request", async (tx, customer) => {
    mustBeWorking(customer);
    await mustBeCovered(tx, customerId);
    if (dueOn && dueOn < cairoDay()) throw new DomainError("الموعد ده فات. اختار يوم من النهارده وطالع.");
    const template = templateId
      ? await tx.query.taskTemplates.findFirst({ where: eq(taskTemplates.id, templateId) })
      : null;
    if (templateId && !template) throw new DomainError("المهمة دي مش من المهام الجاهزة.");
    if (template && !template.active) throw new DomainError(`مهمة «${template.name}» اتوقفت. اختار مهمة تانية.`);
    const [branch] = branchId
      ? await tx
          .select()
          .from(branches)
          .where(and(eq(branches.id, branchId), eq(branches.customerId, customerId)))
      : [];
    if (branchId && !branch) throw new DomainError("الفرع ده مش موجود.");
    const [owner] = await tx
      .select()
      .from(customerOwners)
      .where(and(eq(customerOwners.customerId, customerId), eq(customerOwners.slot, "operations")));
    const name = template?.name ?? title;
    await tx.insert(tasks).values({
      customerId,
      templateId,
      branchId,
      title: name,
      dueOn,
      assigneeId: owner?.userId,
      createdBy: actor.id,
    });
    const data = { title: name, branch: branch?.name ?? null, dueOn };
    await recordEvent(tx, { type: "task.added", actorId: actor.id, customerId, data });
  });

type TaskRef = { customerId: string; id: string };
const changeTask = (
  actor: Actor,
  { customerId, id }: TaskRef,
  run: (tx: Tx, task: typeof tasks.$inferSelect, about: { title: string; branch: string | null }) => Promise<void>,
) =>
  changeCustomer(actor, customerId, "operations.work", async (tx, customer) => {
    mustBeWorking(customer);
    const [found] = await tx
      .select({ task: tasks, branch: branches.name })
      .from(tasks)
      .leftJoin(branches, eq(branches.id, tasks.branchId))
      .where(and(eq(tasks.customerId, customerId), eq(tasks.id, id)));
    if (!found) throw new DomainError("المهمة دي اتشالت.");
    await run(tx, found.task, { title: found.task.title, branch: found.branch });
  });

/** BR-11: done is done, with nobody to approve it. A slip of the finger can be taken back. */
export const finishTask = (actor: Actor, input: TaskRef & { done: boolean }) =>
  changeTask(actor, input, async (tx, task, data) => {
    if (Boolean(task.doneAt) === input.done) return;
    const [owner] = await tx
      .select()
      .from(customerOwners)
      .where(and(eq(customerOwners.customerId, task.customerId), eq(customerOwners.slot, "operations")));
    await tx
      .update(tasks)
      .set(
        input.done
          ? { doneAt: new Date(), doneBy: actor.id }
          : { doneAt: null, doneBy: null, assigneeId: owner?.userId ?? null },
      )
      .where(eq(tasks.id, task.id));
    if (input.done) await stopTimersOn(tx, task.id);
    const type = input.done ? "task.done" : "task.undone";
    await recordEvent(tx, { type, actorId: actor.id, customerId: task.customerId, data });
  });

const mustBeOpen = (task: typeof tasks.$inferSelect) => {
  if (task.doneAt) throw new DomainError("المهمة دي خلصت خلاص.");
};
export const moveTask = (actor: Actor, input: TaskRef & { dueOn: string | null }) =>
  changeTask(actor, input, async (tx, task, about) => {
    mustBeOpen(task);
    const { dueOn } = input;
    if (task.dueOn === dueOn) return;
    if (dueOn && dueOn < cairoDay()) throw new DomainError("الموعد ده فات. اختار يوم من النهارده وطالع.");
    await tx.update(tasks).set({ dueOn }).where(eq(tasks.id, task.id));
    const data = { ...about, from: task.dueOn, to: dueOn };
    await recordEvent(tx, { type: "task.moved", actorId: actor.id, customerId: task.customerId, data });
  });

export const removeTask = (actor: Actor, input: TaskRef) =>
  changeTask(actor, input, async (tx, task, data) => {
    mustBeOpen(task);
    await tx.delete(tasks).where(eq(tasks.id, task.id));
    await recordEvent(tx, { type: "task.removed", actorId: actor.id, customerId: task.customerId, data });
  });

/** A one-time service has no subscription after it: when the work is finished, so are we. */
export const finishService = (actor: Actor, customerId: string) =>
  changeCustomer(actor, customerId, "operations.work", async (tx, customer) => {
    if (customer.stage !== "one_time") throw new DomainError("القفل للخدمة اللي لمرة واحدة بس.");
    const [work] = await tx
      .select({ all: count(), open: sql`count(*) filter (where ${tasks.doneAt} is null)`.mapWith(Number) })
      .from(tasks)
      .where(eq(tasks.customerId, customerId));
    const [trouble] = await tx
      .select({ all: count(), open: sql`count(*) filter (where ${unsolved})`.mapWith(Number) })
      .from(issues)
      .where(eq(issues.customerId, customerId));
    if (work?.open) throw new DomainError("لسه فيه مهام ما خلصتش.");
    if (trouble?.open) throw new DomainError("لسه فيه مشكلة تقنية ما اتحلتش.");
    if (!work?.all && !trouble?.all) throw new DomainError("سجّل الشغل اللي اتعمل للعميل الأول.");
    await moveTo(tx, customerId, "done");
    await recordEvent(tx, { type: "service.finished", actorId: actor.id, customerId, data: {} });
  });

/** The customer came back with a complaint, or it was closed by mistake: a manager's decision. */
export const resumeService = (actor: Actor, customerId: string) =>
  changeCustomer(actor, customerId, "customer.assign", async (tx, customer) => {
    if (customer.stage !== "done") throw new DomainError("العميل ده لسه شغّالين معاه.");
    if (await currentTerm(tx, customerId)) throw new DomainError("ده كان عميل اشتراك. جدّد اشتراكه وهيرجع للشغل.");
    await moveTo(tx, customerId, "one_time");
    await recordEvent(tx, { type: "service.resumed", actorId: actor.id, customerId, data: {} });
  });
