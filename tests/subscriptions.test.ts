import { and, desc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { addDays, addMonths, cairoDay, monthOf } from "@/lib/dates";
import { alertFor, firstAlert, urgency } from "@/lib/journey";
import type { RenewalStatus, Slot, Stage } from "@/lib/labels";
import type { Actor } from "@/lib/policy";
import { db, pool } from "@/server/db";
import {
  customerOwners,
  customers,
  deals,
  events,
  instalments,
  leaves,
  monthlyReports,
  notifications,
  onboardings,
  plans,
  subscriptionExceptions,
  subscriptions,
} from "@/server/db/schema";
import { customerFile } from "@/server/domain/customer-file";
import { claimSlot } from "@/server/domain/customers";
import { completeOnboarding } from "@/server/domain/onboarding";
import { addTask, finishTask, resumeService, tasksOf } from "@/server/domain/operations";
import { openReports, readReport, reportsDesk, returnReport, reviewReport, writeReport } from "@/server/domain/reports";
import { salesBoard } from "@/server/domain/sales";
import {
  accountsDesk,
  alertRenewals,
  closeRefused,
  followUpRenewal,
  makeException,
  refuseRenewal,
  renewalDates,
  renewSubscription,
  startSubscriptions,
} from "@/server/domain/subscriptions";
import { actorFor } from "./actor";

let gm: Actor;
let manager: Actor;
let accounts: Actor;
let operator: Actor;
let seller: Actor;
let clerk: Actor;
beforeAll(async () => {
  [gm, manager, accounts, operator, seller, clerk] = (await Promise.all(
    ["gm", "relationship.manager", "accounts", "operations", "sales", "onboarding"].map(actorFor),
  )) as [Actor, Actor, Actor, Actor, Actor, Actor];
});
afterAll(() => pool.end());

const today = cairoDay();
const plan = async (key: string) => (await db.query.plans.findFirst({ where: eq(plans.key, key) }))?.id as string;
let n = 0;
type Setup = {
  stage?: Stage;
  owners?: Partial<Record<Slot, Actor>>;
  paidOn?: string;
  startsOn?: string;
  endsOn?: string;
  renewal?: RenewalStatus;
};
async function add({ stage = "subscription", owners, ...term }: Setup) {
  const [customer] = await db
    .insert(customers)
    .values({ name: `اشتراك اختبار ${++n}`, stage })
    .returning();
  const customerId = customer?.id as string;
  const held = Object.entries(owners ?? { account_manager: accounts, operations: operator });
  if (held.length) {
    await db.insert(customerOwners).values(held.map(([slot, a]) => ({ customerId, slot: slot as Slot, userId: a.id })));
  }
  const planId = await plan("monthly");
  const paidOn = term.paidOn ?? addDays(term.startsOn ?? addDays(term.endsOn ?? today, -30), -14);
  await db.insert(deals).values({ customerId, column: "won", planId, value: 450_000, paidOn, branchesCount: 2 });
  const startsOn = term.endsOn ? (term.startsOn ?? addDays(term.endsOn, -30)) : null;
  await db.insert(subscriptions).values({
    customerId,
    planId,
    value: 450_000,
    paidOn,
    startsOn,
    endsOn: term.endsOn,
    renewal: term.renewal,
    lockedAt: startsOn ? new Date() : null,
  });
  return customerId;
}
const termsOf = (customerId: string) =>
  db.query.subscriptions.findMany({
    where: eq(subscriptions.customerId, customerId),
    orderBy: desc(subscriptions.createdAt),
  });
const latest = async (customerId: string) => (await termsOf(customerId))[0];
const stageOf = async (id: string) => (await db.query.customers.findFirst({ where: eq(customers.id, id) }))?.stage;
const typesOf = async (id: string) =>
  (await db.select().from(events).where(eq(events.customerId, id))).map((e) => e.type);
const noticesOf = (customerId: string, type: string) =>
  db.query.notifications.findMany({
    where: and(eq(notifications.customerId, customerId), eq(notifications.type, type)),
  });
const receipt = { name: "receipt.png", content: new Uint8Array([1, 2, 3]) };

describe("BR-06: the start", () => {
  test("14 days after payment it gets its dates and its lock, once, and the customer moves on", async () => {
    const due = await add({ stage: "operations", paidOn: addDays(today, -14) });
    const early = await add({ stage: "operations", paidOn: addDays(today, -13) });
    await Promise.all([startSubscriptions(), startSubscriptions()]);
    expect(await latest(due)).toMatchObject({ startsOn: today, endsOn: addDays(addMonths(today, 1), -1) });
    expect((await latest(due))?.lockedAt).toBeInstanceOf(Date);
    expect(await stageOf(due)).toBe("subscription");
    expect((await typesOf(due)).filter((t) => t === "subscription.started")).toHaveLength(1);
    expect(await latest(early)).toMatchObject({ startsOn: null, lockedAt: null });
    expect(await stageOf(early)).toBe("operations");
    await startSubscriptions(addDays(today, 1));
    expect((await latest(early))?.startsOn).toBe(addDays(today, 1));
  });
  test("it does not wait for onboarding, which then hands over straight to the subscription", async () => {
    const id = await add({ stage: "onboarding", owners: { onboarding: manager }, paidOn: addDays(today, -20) });
    await db.insert(onboardings).values({ customerId: id, column: "in_progress" });
    await startSubscriptions();
    expect((await latest(id))?.startsOn).toBe(addDays(today, -6));
    expect(await stageOf(id)).toBe("onboarding");
    await completeOnboarding(manager, id);
    expect(await stageOf(id)).toBe("subscription");
    // The one who prepared it also manages accounts, so it stays with them.
    const owners = await db.query.customerOwners.findMany({ where: eq(customerOwners.customerId, id) });
    expect(owners.find((o) => o.slot === "account_manager")?.userId).toBe(manager.id);
  });
  test("prepared by someone else, it waits for an account manager to claim it", async () => {
    const id = await add({ stage: "onboarding", owners: { onboarding: clerk }, paidOn: today });
    await db.insert(onboardings).values({ customerId: id, column: "in_progress" });
    await completeOnboarding(clerk, id);
    expect((await accountsDesk(accounts)).queue.some((r) => r.id === id)).toBe(true);
    await claimSlot(accounts, { customerId: id, slot: "account_manager" });
    const desk = await accountsDesk(accounts);
    expect(desk.queue.some((r) => r.id === id)).toBe(false);
    expect(desk.held.some((r) => r.id === id)).toBe(true);
  });
});

describe("BR-07: an exception", () => {
  test("only the general manager, only with other dates, and it stays on record", async () => {
    const id = await add({ endsOn: addDays(today, 10) });
    const dates = { customerId: id, startsOn: addDays(today, -20), endsOn: addDays(today, 24), reason: "تأخير مننا" };
    await expect(makeException(manager, dates)).rejects.toThrow("صلاحياتك");
    await expect(makeException(gm, { ...dates, endsOn: addDays(today, -21) })).rejects.toThrow("بعد بدايته");
    await makeException(gm, dates);
    expect(await latest(id)).toMatchObject({ startsOn: dates.startsOn, endsOn: dates.endsOn });
    await expect(makeException(gm, dates)).rejects.toThrow("زي ما هي");
    const [record] = await db
      .select()
      .from(subscriptionExceptions)
      .where(eq(subscriptionExceptions.approvedBy, gm.id))
      .orderBy(desc(subscriptionExceptions.at));
    expect(record).toMatchObject({ reason: "تأخير مننا", before: { endsOn: addDays(today, 10) } });
    expect((await noticesOf(id, "subscription.changed")).map((x) => x.userId).sort()).toEqual(
      [accounts.id, operator.id].sort(),
    );
    const waiting = await add({ paidOn: today });
    await expect(makeException(gm, { ...dates, customerId: waiting })).rejects.toThrow("لسه ما بدأش");
  });
});

describe("BR-08: warnings", () => {
  test("which one applies", () => {
    expect([31, 30, 16, 15, 8, 7, 0, -1].map((left) => alertFor(left, 30))).toEqual([null, 30, 30, 15, 15, 7, 7, null]);
    // One month starts with 30 days left. Warning about its end on the first day helps nobody.
    expect(["2027-01-31", "2027-02-01"].map((end) => firstAlert("2027-01-01", end))).toEqual([15, 30]);
    expect([30, 16, 15, 7].map((left) => alertFor(left, 15))).toEqual([null, null, 15, 7]);
    const near = (left: number) => urgency({ startsOn: addDays(today, -60), endsOn: addDays(today, left) });
    expect([31, 30, 8, 7, -5].map(near)).toEqual(["calm", "soon", "soon", "urgent", "urgent"]);
    expect(urgency({ startsOn: null, endsOn: null })).toBe("calm");
  });
  test("three of them, each once, to the account manager and nobody else", async () => {
    const id = await add({ startsOn: addDays(today, -60), endsOn: addDays(today, 30) });
    for (const day of [0, 0, 1, 15, 16, 23, 23]) await alertRenewals(addDays(today, day));
    const sent = await noticesOf(id, "renewal.due");
    expect(sent.map((x) => x.data.milestone).sort()).toEqual([15, 30, 7]);
    expect(new Set(sent.map((x) => x.userId))).toEqual(new Set([accounts.id]));
    expect(sent.filter((x) => x.important).map((x) => x.data.milestone)).toEqual([7]);
  });
  test("whoever stands in for the account manager hears it as well, also when the leave begins later", async () => {
    const id = await add({ startsOn: addDays(today, -60), endsOn: addDays(today, 30) });
    await alertRenewals(today);
    const days = { startsOn: addDays(today, 1), endsOn: addDays(today, 3) };
    const [leave] = await db
      .insert(leaves)
      .values({ userId: accounts.id, substituteId: clerk.id, ...days })
      .returning();
    for (const day of [1, 1, 2]) await alertRenewals(addDays(today, day));
    await db.delete(leaves).where(eq(leaves.id, leave?.id as string));
    const sent = await noticesOf(id, "renewal.due");
    expect(sent.map((x) => x.userId).sort()).toEqual([accounts.id, clerk.id].sort());
  });
  test("silence once the customer refused or renewed", async () => {
    const refused = await add({ endsOn: addDays(today, 5), renewal: "refused" });
    const renewed = await add({ endsOn: addDays(today, 5) });
    await renewSubscription(accounts, await offer(renewed), receipt);
    await alertRenewals();
    expect(await noticesOf(refused, "renewal.due")).toHaveLength(0);
    expect(await noticesOf(renewed, "renewal.due")).toHaveLength(0);
  });
});

const offer = async (customerId: string, over = {}) => ({
  customerId,
  endsOn: (await latest(customerId))?.endsOn as string,
  planId: await plan("quarterly"),
  value: 1_200_000,
  paidOn: today,
  payments: [
    { amount: 600_000, dueOn: today },
    { amount: 600_000, dueOn: addMonths(today, 1) },
  ],
  ...over,
});
describe("renewing", () => {
  test("continues where the last term ended, or starts when it is paid for after a gap", () => {
    expect(renewalDates("2026-12-31", "2026-12-20", 3)).toEqual({ startsOn: "2027-01-01", endsOn: "2027-03-31" });
    expect(renewalDates("2026-12-31", "2027-01-10", 1)).toEqual({ startsOn: "2027-01-10", endsOn: "2027-02-09" });
  });
  test("adds a locked term and its payments, lifts the block, and tells operations", async () => {
    const id = await add({ endsOn: addDays(today, -3) });
    await expect(
      addTask(operator, { customerId: id, templateId: null, title: "م", branchId: null, dueOn: null }),
    ).rejects.toThrow("يتجدد");
    await expect(renewSubscription(seller, await offer(id), receipt)).rejects.toThrow("مش موجود");
    await expect(renewSubscription(operator, await offer(id), receipt)).rejects.toThrow("صلاحياتك");
    const once = await offer(id, { planId: await plan("one_time") });
    await expect(renewSubscription(accounts, once, receipt)).rejects.toThrow("خطة اشتراك");

    // Two clicks, one renewal.
    const same = await offer(id);
    const tries = await Promise.allSettled([1, 2].map(() => renewSubscription(accounts, same, receipt)));
    expect(tries.map((t) => t.status).sort()).toEqual(["fulfilled", "rejected"].sort());
    const [current, before] = await termsOf(id);
    expect(before?.renewal).toBe("renewed");
    expect(current).toMatchObject({ startsOn: today, endsOn: addDays(addMonths(today, 3), -1), renewal: "none" });
    expect(current?.lockedAt).toBeInstanceOf(Date);
    const [deal] = await db.query.deals.findMany({ where: and(eq(deals.customerId, id), eq(deals.isRenewal, true)) });
    expect(deal).toMatchObject({ value: 1_200_000, branchesCount: 2 });
    expect(await db.$count(instalments, eq(instalments.dealId, deal?.id as string))).toBe(2);
    expect((await customerFile(accounts, id))?.expired).toBe(false);
    await addTask(operator, { customerId: id, templateId: null, title: "مهمة", branchId: null, dueOn: null });
    expect((await noticesOf(id, "subscription.renewed")).map((x) => x.userId)).toEqual([operator.id]);
    // It is not a new sale.
    const card = (await salesBoard(gm, { all: true })).find((c) => c.id === id);
    expect(card?.deal?.value).toBe(450_000);
  });
  test("ahead of time once, not twice", async () => {
    const id = await add({ endsOn: addDays(today, 5) });
    await renewSubscription(accounts, await offer(id), receipt);
    expect((await latest(id))?.startsOn).toBe(addDays(today, 6));
    await expect(renewSubscription(accounts, await offer(id), receipt)).rejects.toThrow("متجدد خلاص");
    await expect(refuseRenewal(accounts, { customerId: id, reason: "غيّر رأيه" })).rejects.toThrow("متجدد خلاص");
    expect((await accountsDesk(accounts)).renewals.some((r) => r.id === id)).toBe(false);
  });
  test("a refusal keeps the work going to the last day, then closes when nothing is open", async () => {
    const id = await add({ endsOn: addDays(today, 5) });
    await followUpRenewal(accounts, { customerId: id, note: "بيفكر" });
    expect((await accountsDesk(accounts)).renewals.find((r) => r.id === id)).toMatchObject({
      renewal: "followed_up",
      note: "بيفكر",
    });
    await refuseRenewal(accounts, { customerId: id, reason: "السعر" });
    expect((await customerFile(accounts, id))?.nextStep).toContain("رفض التجديد");
    await addTask(operator, { customerId: id, templateId: null, title: "تسليم", branchId: null, dueOn: null });
    await closeRefused(addDays(today, 5));
    await closeRefused(addDays(today, 6));
    expect(await stageOf(id)).toBe("subscription");
    const [open] = (await tasksOf(id)).open;
    await finishTask(operator, { customerId: id, id: open?.id as string, done: true });
    await closeRefused(addDays(today, 6));
    expect(await stageOf(id)).toBe("done");
    // Coming back means renewing, not just reopening.
    await expect(resumeService(gm, id)).rejects.toThrow("جدّد");
    await renewSubscription(accounts, await offer(id), receipt);
    expect(await stageOf(id)).toBe("subscription");
  });
});

describe("monthly reports", () => {
  const first = monthOf(addMonths(today, 1));
  const period = monthOf(today);
  const text = { performance: "أداء", workDone: "شغل", recommendations: "" };
  const reportOf = async (customerId: string) =>
    db.query.monthlyReports.findFirst({
      where: and(eq(monthlyReports.customerId, customerId), eq(monthlyReports.period, period)),
    });
  test("one for every subscription that ran in the month, whenever the job runs in the first days", async () => {
    const running = await add({ startsOn: addDays(period, -40), endsOn: addDays(first, 40) });
    const barely = await add({ startsOn: addDays(first, -3), endsOn: addDays(first, 40) });
    const over = await add({ startsOn: addDays(period, -60), endsOn: addDays(period, -1) });
    expect(await openReports(addDays(first, 3))).toEqual({ opened: 0 });
    await openReports(first);
    await openReports(addDays(first, 1));
    expect(await reportOf(running)).toMatchObject({ status: "not_started" });
    expect(await db.$count(monthlyReports, eq(monthlyReports.customerId, running))).toBe(1);
    expect(await reportOf(barely)).toBeUndefined();
    expect(await reportOf(over)).toBeUndefined();
  });
  test("operations writes, the account manager returns it, reviews it and sends it", async () => {
    const id = await add({ startsOn: addDays(period, -40), endsOn: addDays(first, 40) });
    await openReports(first);
    const ref = { customerId: id, id: (await reportOf(id))?.id as string };
    await expect(writeReport(accounts, { ...ref, ...text, finished: true })).rejects.toThrow("صلاحياتك");
    await expect(reviewReport(accounts, { ...ref, ...text, sent: true })).rejects.toThrow("التشغيل لسه");
    await writeReport(operator, { ...ref, ...text, workDone: "", finished: false });
    await expect(writeReport(operator, { ...ref, ...text, workDone: "", finished: true })).rejects.toThrow("اكتب");
    await writeReport(operator, { ...ref, ...text, finished: true });
    expect((await noticesOf(id, "report.ready")).map((x) => x.userId)).toEqual([accounts.id]);
    await expect(writeReport(operator, { ...ref, ...text, finished: true })).rejects.toThrow("عند مدير الحساب");
    await returnReport(accounts, { ...ref, note: "ضيف الأرقام" });
    expect((await noticesOf(id, "report.returned")).map((x) => x.userId)).toEqual([operator.id]);
    const mine = (await reportsDesk(operator)).find((r) => r.id === ref.id);
    expect(mine).toMatchObject({ writes: true, reviews: false, returnNote: "ضيف الأرقام" });
    await writeReport(operator, { ...ref, ...text, performance: "أداء بالأرقام", finished: true });
    await reviewReport(accounts, { ...ref, ...text, performance: "أداء بالأرقام", sent: false });
    expect((await reportOf(id))?.status).toBe("in_review");
    await reviewReport(accounts, { ...ref, ...text, performance: "أداء بالأرقام", sent: true });
    expect(await reportOf(id)).toMatchObject({ status: "sent", reviewedBy: accounts.id, writtenBy: operator.id });
    await expect(reviewReport(accounts, { ...ref, ...text, sent: false })).rejects.toThrow("اتبعت");
    expect(await readReport(operator, ref.id)).toMatchObject({ performance: "أداء بالأرقام" });
    expect(await readReport(seller, ref.id)).toBeNull();
  });
  test("a report whose next step belongs to nobody is told to the manager of that department", async () => {
    const id = await add({ startsOn: addDays(period, -40), endsOn: addDays(first, 40), owners: {} });
    await openReports(first);
    const ref = { customerId: id, id: (await reportOf(id))?.id as string };
    const boss = await actorFor("operations.manager");
    await writeReport(boss, { ...ref, ...text, finished: true });
    expect((await noticesOf(id, "report.ready")).map((x) => x.userId)).toEqual([manager.id]);
    await returnReport(manager, { ...ref, note: "ضيف الأرقام" });
    expect((await noticesOf(id, "report.returned")).map((x) => x.userId)).toEqual([boss.id]);
  });
  test("while the one who writes is away, a returned report also reaches whoever stands in", async () => {
    const id = await add({ startsOn: addDays(period, -40), endsOn: addDays(first, 40) });
    await openReports(first);
    const ref = { customerId: id, id: (await reportOf(id))?.id as string };
    await writeReport(operator, { ...ref, ...text, finished: true });
    const standIn = await actorFor("technical");
    const [away] = await db
      .insert(leaves)
      .values({ userId: operator.id, substituteId: standIn.id, startsOn: today, endsOn: today })
      .returning();
    await returnReport(accounts, { ...ref, note: "ضيف الأرقام" });
    await db.delete(leaves).where(eq(leaves.id, away?.id as string));
    expect((await noticesOf(id, "report.returned")).map((x) => x.userId).sort()).toEqual(
      [operator.id, standIn.id].sort(),
    );
  });
});
