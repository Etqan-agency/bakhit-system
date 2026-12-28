import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { addDays, cairoDay } from "@/lib/dates";
import type { Slot, Stage } from "@/lib/labels";
import type { Actor } from "@/lib/policy";
import { db, pool } from "@/server/db";
import {
  branches,
  customerOwners,
  customers,
  events,
  issues,
  notifications,
  plans,
  subscriptions,
  tasks,
} from "@/server/db/schema";
import { customerFile } from "@/server/domain/customer-file";
import { assignCustomers, claimSlot } from "@/server/domain/customers";
import {
  claimIssue,
  issuesDesk,
  issuesOf,
  raiseIssue,
  reopenIssue,
  solveIssue,
  startIssue,
} from "@/server/domain/issues";
import { needsYou } from "@/server/domain/needs";
import { readNotice } from "@/server/domain/notices";
import {
  addTask,
  finishService,
  finishTask,
  listTemplates,
  moveTask,
  myTasks,
  operationsDesk,
  removeTask,
  resumeService,
  tasksOf,
} from "@/server/domain/operations";
import { actorFor } from "./actor";

let gm: Actor;
let manager: Actor;
let operator: Actor;
let technician: Actor;
let accounts: Actor;
let seller: Actor;
beforeAll(async () => {
  [gm, manager, operator, technician, accounts, seller] = (await Promise.all(
    ["gm", "operations.manager", "operations", "technical", "accounts", "sales"].map(actorFor),
  )) as [Actor, Actor, Actor, Actor, Actor, Actor];
});
afterAll(() => pool.end());

const today = cairoDay();
let n = 0;
type Setup = { stage?: Stage; owners?: Partial<Record<Slot, Actor>>; endsOn?: string };
async function add({ stage = "operations", owners = {}, endsOn }: Setup = {}) {
  const [customer] = await db
    .insert(customers)
    .values({ name: `تشغيل اختبار ${++n}`, stage })
    .returning();
  const customerId = customer?.id as string;
  const held = Object.entries(owners).map(([slot, a]) => ({ customerId, slot: slot as Slot, userId: a.id }));
  if (held.length) await db.insert(customerOwners).values(held);
  if (endsOn) {
    const plan = await db.query.plans.findFirst({ where: eq(plans.key, "monthly") });
    const startsOn = addDays(endsOn, -30);
    await db.insert(subscriptions).values({
      customerId,
      planId: plan?.id as string,
      value: 1,
      paidOn: addDays(startsOn, -14),
      startsOn,
      endsOn,
      lockedAt: new Date(),
    });
  }
  return customerId;
}
const task = (customerId: string, over = {}) => ({
  customerId,
  templateId: null,
  title: "مهمة",
  branchId: null,
  dueOn: null,
  ...over,
});
const issue = (customerId: string, title = "مشكلة", specialistId: string | null = null) => ({
  customerId,
  type: "suspension" as const,
  title,
  specialistId,
});
const holder = async (customerId: string, slot: Slot) => {
  const at = and(eq(customerOwners.customerId, customerId), eq(customerOwners.slot, slot));
  return (await db.query.customerOwners.findFirst({ where: at }))?.userId;
};
const typesOf = async (id: string) =>
  (await db.select().from(events).where(eq(events.customerId, id))).map((e) => e.type);
const noticesOf = (customerId: string) =>
  db.select().from(notifications).where(eq(notifications.customerId, customerId));
const firstIssue = async (customerId: string, title: string) =>
  (await issuesOf(customerId)).find((i) => i.title === title)?.id as string;

describe("the queue", () => {
  test("BR-09: active first, expired last, and expired cannot be started", async () => {
    const expired = await add({
      stage: "subscription",
      owners: { account_manager: accounts },
      endsOn: addDays(today, -1),
    });
    const pending = await add();
    const active = await add({ endsOn: addDays(today, 10) });
    const { queue } = await operationsDesk(operator);
    const at = (id: string) => queue.findIndex((r) => r.id === id);
    expect(at(active)).toBeGreaterThanOrEqual(0);
    expect(at(active)).toBeLessThan(at(pending));
    expect(at(pending)).toBeLessThan(at(expired));
    expect(queue[at(expired)]?.expired).toBe(true);

    await expect(claimSlot(operator, { customerId: expired, slot: "operations" })).rejects.toThrow("يتجدد");
    const hand = { customerIds: [expired], userId: operator.id, slot: "operations" as const };
    await expect(assignCustomers(manager, hand)).rejects.toThrow("يتجدد");
    await expect(addTask(accounts, task(expired))).rejects.toThrow("يتجدد");
    await expect(raiseIssue(accounts, issue(expired))).rejects.toThrow("يتجدد");
    expect(await holder(expired, "operations")).toBeUndefined();
    expect((await customerFile(accounts, expired))?.nextStep).toContain("خلص");
  });
  test("claiming brings the waiting tasks along, and only the first one gets it", async () => {
    const id = await add({ owners: { account_manager: accounts } });
    await addTask(accounts, task(id));
    expect((await db.query.tasks.findFirst({ where: eq(tasks.customerId, id) }))?.assigneeId).toBeNull();
    const tries = await Promise.allSettled(
      [operator, technician].map((a) => claimSlot(a, { customerId: id, slot: "operations" })),
    );
    expect(tries.filter((t) => t.status === "fulfilled")).toHaveLength(1);
    const winner = tries[0]?.status === "fulfilled" ? operator : technician;
    expect((await myTasks(winner)).some((t) => t.customer.id === id)).toBe(true);
    expect((await operationsDesk(winner)).mine.some((r) => r.id === id)).toBe(true);
  });
  test("BR-10: a colleague's customer is there to see, not to open or take; a manager moves it with its tasks", async () => {
    const id = await add({ owners: { operations: operator } });
    await addTask(operator, task(id));
    const seen = (await operationsDesk(technician)).colleagues.find((r) => r.id === id);
    expect(seen).toMatchObject({ readable: false, open: 1 });
    expect(await customerFile(technician, id)).toBeNull();
    await expect(claimSlot(technician, { customerId: id, slot: "operations" })).rejects.toThrow("سبقك");
    const hand = { customerIds: [id], userId: technician.id, slot: "operations" as const };
    await expect(assignCustomers(operator, hand)).rejects.toThrow("صلاحياتك");
    await assignCustomers(manager, hand);
    expect((await myTasks(technician)).some((t) => t.customer.id === id)).toBe(true);
    expect((await myTasks(operator)).some((t) => t.customer.id === id)).toBe(false);
  });
  test("someone outside operations does not get the colleagues list", async () => {
    const id = await add({ owners: { operations: operator } });
    const desk = await operationsDesk(seller);
    expect([...desk.queue, ...desk.colleagues].some((r) => r.id === id)).toBe(false);
  });
});

describe("tasks", () => {
  test("BR-11: from a template, for a branch, done without approval and taken back", async () => {
    const id = await add({ owners: { operations: operator } });
    const [branch] = await db.insert(branches).values({ customerId: id, name: "فرع الدقي" }).returning();
    const [template] = await listTemplates();
    const input = task(id, { templateId: template?.id, title: "", branchId: branch?.id, dueOn: today });
    await addTask(operator, input);
    const [open] = (await tasksOf(id)).open;
    expect(open).toMatchObject({ title: template?.name, branch: "فرع الدقي", dueOn: today });
    const ref = { customerId: id, id: open?.id as string };
    await finishTask(operator, { ...ref, done: true });
    expect((await tasksOf(id)).done[0]).toMatchObject({ doneBy: operator.name });
    await expect(moveTask(operator, { ...ref, dueOn: null })).rejects.toThrow("خلصت");
    await expect(removeTask(operator, ref)).rejects.toThrow("خلصت");
    await finishTask(operator, { ...ref, done: false });
    await moveTask(operator, { ...ref, dueOn: addDays(today, 3) });
    expect((await tasksOf(id)).open[0]?.dueOn).toBe(addDays(today, 3));
    await removeTask(operator, ref);
    expect(await tasksOf(id)).toEqual({ open: [], done: [], finished: 0 });
    expect(await typesOf(id)).toEqual(
      expect.arrayContaining(["task.added", "task.done", "task.undone", "task.moved", "task.removed"]),
    );
  });
  test("refused: a past day, someone else's branch, too early, and people who have no part in it", async () => {
    const id = await add({ owners: { operations: operator, account_manager: accounts, sales: seller } });
    const other = await add();
    const [branch] = await db.insert(branches).values({ customerId: other, name: "فرع" }).returning();
    await expect(addTask(operator, task(id, { dueOn: addDays(today, -1) }))).rejects.toThrow("فات");
    await expect(addTask(operator, task(id, { branchId: branch?.id }))).rejects.toThrow("الفرع");
    await expect(addTask(seller, task(id))).rejects.toThrow("صلاحياتك");
    await addTask(accounts, task(id));
    const [open] = (await tasksOf(id)).open;
    const ref = { customerId: id, id: open?.id as string };
    await expect(finishTask(accounts, { ...ref, done: true })).rejects.toThrow("صلاحياتك");
    // An id from another customer is not found through this one.
    await expect(finishTask(manager, { customerId: other, id: ref.id, done: true })).rejects.toThrow("اتشالت");
    const early = await add({ stage: "onboarding", owners: { onboarding: accounts, account_manager: accounts } });
    await expect(addTask(accounts, task(early))).rejects.toThrow("بعد ما التجهيز");
  });
  test("a one-time service closes when nothing is open, and a manager can bring it back", async () => {
    const id = await add({ stage: "one_time", owners: { operations: operator } });
    await expect(finishService(operator, id)).rejects.toThrow("سجّل الشغل");
    await addTask(operator, task(id));
    await expect(finishService(operator, id)).rejects.toThrow("ما خلصتش");
    const [open] = (await tasksOf(id)).open;
    await finishTask(operator, { customerId: id, id: open?.id as string, done: true });
    await finishService(operator, id);
    expect((await db.query.customers.findFirst({ where: eq(customers.id, id) }))?.stage).toBe("done");
    await expect(addTask(operator, task(id))).rejects.toThrow("اتقفل");
    await expect(resumeService(operator, id)).rejects.toThrow("صلاحياتك");
    await resumeService(manager, id);
    await addTask(operator, task(id));
    const running = await add({ owners: { operations: operator } });
    await expect(finishService(operator, running)).rejects.toThrow("لمرة واحدة");
  });
});

describe("issues", () => {
  const owners = () => ({ operations: operator, account_manager: accounts });
  test("BR-12, BR-13: solving one leaves the other; the specialist goes with the last; the team hears", async () => {
    const id = await add({ owners: owners() });
    await raiseIssue(operator, issue(id, "أولى"));
    await raiseIssue(operator, issue(id, "تانية"));
    expect((await customerFile(technician, id))?.issues).toEqual({ open: 2, unclaimed: 2 });
    const [first, second] = [await firstIssue(id, "أولى"), await firstIssue(id, "تانية")];
    await claimIssue(technician, { customerId: id, id: first });
    const taken = await issuesOf(id);
    expect(taken.map((i) => [i.title, i.status, i.specialist?.id])).toEqual([
      ["أولى", "in_progress", technician.id],
      ["تانية", "open", technician.id],
    ]);
    expect(await solveIssue(technician, { customerId: id, id: first })).toBe(1);
    expect(await holder(id, "technical")).toBe(technician.id);
    await startIssue(technician, { customerId: id, id: second });
    expect(await solveIssue(technician, { customerId: id, id: second })).toBe(0);
    expect(await holder(id, "technical")).toBeUndefined();
    expect(await holder(id, "operations")).toBe(operator.id);
    expect(await customerFile(technician, id)).toBeNull();

    const told = (await noticesOf(id)).filter((x) => x.type === "issue.solved");
    expect(told.map((x) => x.userId).sort()).toEqual([operator.id, operator.id, accounts.id, accounts.id].sort());
    expect(await typesOf(id)).toEqual(expect.arrayContaining(["issue.raised", "issue.solved", "customer.released"]));
    const { solved } = await issuesDesk(technician);
    expect(solved.find((i) => i.id === first)).toMatchObject({ readable: false, may: { reopen: false } });
  });
  test("two solved at the same moment still release the specialist", async () => {
    const id = await add({ owners: owners() });
    await raiseIssue(operator, issue(id, "أ", technician.id));
    await raiseIssue(operator, issue(id, "ب"));
    const ids = (await issuesOf(id)).map((i) => i.id);
    expect((await issuesOf(id)).every((i) => i.specialist?.id === technician.id)).toBe(true);
    const left = await Promise.all(ids.map((one) => solveIssue(manager, { customerId: id, id: one })));
    expect(left.sort()).toEqual([0, 1]);
    expect(await holder(id, "technical")).toBeUndefined();
  });
  test("reopening gives it back to the one who solved it", async () => {
    const id = await add({ owners: owners() });
    await raiseIssue(operator, issue(id, "بترجع", technician.id));
    const ref = { customerId: id, id: await firstIssue(id, "بترجع") };
    await solveIssue(technician, ref);
    await expect(solveIssue(manager, ref)).rejects.toThrow("اتحلت");
    await reopenIssue(accounts, ref);
    expect((await issuesOf(id))[0]).toMatchObject({ status: "open", reopened: 1, specialist: { id: technician.id } });
    expect(await holder(id, "technical")).toBe(technician.id);
    expect((await issuesDesk(technician)).mine.some((i) => i.id === ref.id)).toBe(true);
    const waiting = async () =>
      (await needsYou(technician)).filter(
        (n) => n.kind === "notice" && n.customer?.id === id && /رجعت تاني/.test(n.title),
      );
    const [notice] = await waiting();
    await readNotice(operator, notice?.id as string);
    expect(await waiting()).toHaveLength(1);
    await readNotice(technician, notice?.id as string);
    expect(await waiting()).toHaveLength(0);
  });
  test("refused: the wrong people, someone who is no specialist, and the slot without an issue", async () => {
    const id = await add({ owners: { ...owners(), sales: seller } });
    await expect(raiseIssue(seller, issue(id))).rejects.toThrow("صلاحياتك");
    await expect(raiseIssue(operator, issue(id, "x", seller.id))).rejects.toThrow("مش أخصائي");
    expect(await db.$count(issues, eq(issues.customerId, id))).toBe(0);
    const hand = { customerIds: [id], userId: technician.id, slot: "technical" as const };
    await expect(assignCustomers(gm, hand)).rejects.toThrow("مفيش مشكلات");
    await raiseIssue(operator, issue(id, "x"));
    const ref = { customerId: id, id: await firstIssue(id, "x") };
    await expect(solveIssue(operator, ref)).rejects.toThrow("صلاحياتك");
    await expect(startIssue(manager, ref)).rejects.toThrow("محتاجة أخصائي");
    await assignCustomers(manager, hand);
    expect((await noticesOf(id)).map((x) => [x.userId, x.type])).toEqual([[technician.id, "issue.assigned"]]);
  });
});
