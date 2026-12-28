import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "vitest";
import { addDays, cairoDay } from "@/lib/dates";
import { visibleNav } from "@/lib/nav";
import type { Actor } from "@/lib/policy";
import { can } from "@/lib/policy";
import { spanOf } from "@/lib/span";
import { notNow } from "@/lib/work";
import { db, pool } from "@/server/db";
import {
  customerOwners,
  customers,
  events,
  invitations,
  leaves,
  notifications,
  plans,
  services,
  settings,
  snoozes,
  subscriptions,
  tasks,
  userFunctions,
  users,
} from "@/server/db/schema";
import { addEntry, catalog, moveEntry, renameEntry, switchEntry } from "@/server/domain/catalog";
import { companyFigures } from "@/server/domain/company";
import { customerScope } from "@/server/domain/customers";
import { dayOf, MORNING, weekOfWork } from "@/server/domain/day";
import { addLeave, cancelLeave, listLeaves } from "@/server/domain/leaves";
import { needsYou, snooze } from "@/server/domain/needs";
import { myTasks, operationsDesk } from "@/server/domain/operations";
import {
  acceptInvitation,
  actorOf,
  choicesOf,
  disableMember,
  enableMember,
  invite,
  listMembers,
  rejectApplicant,
  resendInvitation,
  revokeInvitation,
  setPrefs,
  updateMember,
} from "@/server/domain/people";
import { followUpAfter, setFollowUpAfter } from "@/server/domain/settings";
import { applyShares, proposeShares, vacancies } from "@/server/domain/share";
import { crew, nudge, viewBoard, workOf } from "@/server/domain/team";
import { actorFor } from "./actor";

let gm: Actor;
let boss: Actor;
let operator: Actor;
let technical: Actor;
let seller: Actor;
let viewer: Actor;
beforeAll(async () => {
  [gm, boss, operator, technical, seller, viewer] = (await Promise.all(
    ["gm", "operations.manager", "operations", "technical", "sales", "viewer"].map(actorFor),
  )) as [Actor, Actor, Actor, Actor, Actor, Actor];
});
const today = cairoDay();
const later = () => new Date(Date.now() + 3_600_000);

let made: string[] = [];
let people: string[] = [];
afterEach(async () => {
  const ids = [boss, operator, technical, seller, gm].map((a) => a.id);
  await db.delete(leaves).where(inArray(leaves.userId, [...ids, ...people]));
  await db.delete(snoozes).where(inArray(snoozes.userId, ids));
  // Customers and people are never deleted, only finished and switched off.
  if (made.length) {
    await db.delete(customerOwners).where(inArray(customerOwners.customerId, made));
    await db.delete(tasks).where(inArray(tasks.customerId, made));
    await db.update(customers).set({ stage: "done" }).where(inArray(customers.id, made));
  }
  if (people.length) await db.update(users).set({ status: "disabled" }).where(inArray(users.id, people));
  made = [];
  people = [];
});
afterAll(() => pool.end());

async function customer(owner?: Actor) {
  const [row] = await db
    .insert(customers)
    .values({ name: `تجربة ${Math.random()}`, stage: "operations" })
    .returning();
  if (!row) throw new Error("not created");
  made.push(row.id);
  if (owner) await db.insert(customerOwners).values({ customerId: row.id, slot: "operations", userId: owner.id });
  return row;
}
async function newcomer(more: Partial<typeof users.$inferInsert> = {}) {
  const [row] = await db
    .insert(users)
    .values({
      name: "موظف تجربة",
      email: `try-${Math.random().toString(36).slice(2)}@abdallah-bakhit.com`,
      emailVerified: true,
      status: "active",
      departmentId: operator.departmentId,
      approvedAt: new Date(),
      ...more,
    })
    .returning();
  if (!row) throw new Error("not created");
  people.push(row.id);
  await db.insert(userFunctions).values({ userId: row.id, function: "operations" });
  return (await actorOf(row.id)) as Actor;
}
const lastEvent = async (type: string) =>
  (await db.select().from(events).where(eq(events.type, type)).orderBy(desc(events.at)).limit(1))[0];
const sees = async (actor: Actor, id: string) =>
  (await db.$count(customers, and(eq(customers.id, id), await customerScope(actor)))) === 1;
const span = (from: number, to: number) => ({ startsOn: addDays(today, from), endsOn: addDays(today, to) });
const leave = (person: Actor, from: number, to: number, substitute?: Actor) =>
  addLeave(boss, { userId: person.id, ...span(from, to), substituteId: substitute?.id ?? null, note: null });

describe("leaves", () => {
  test("the substitute has the colleague's customers for those days, and not after", async () => {
    const theirs = await customer(technical);
    expect(await sees(operator, theirs.id)).toBe(false);
    await leave(technical, 0, 2, operator);
    const covering = (await actorOf(operator.id)) as Actor;
    expect(covering.covers).toEqual([technical.id]);
    expect(await sees(covering, theirs.id)).toBe(true);
    const [row] = (await listLeaves(boss)).filter((l) => l.person.id === technical.id);
    await cancelLeave(boss, row?.id as string);
    expect((await actorOf(operator.id))?.covers).toEqual([]);
  });
  test("their work is on the substitute's list, marked whose it is", async () => {
    const theirs = await customer(technical);
    await db.insert(tasks).values({ customerId: theirs.id, title: "مهمة", assigneeId: technical.id, dueOn: today });
    await leave(technical, 0, 0, operator);
    const { work, covering } = await dayOf((await actorOf(operator.id)) as Actor);
    expect(work.find((w) => w.customer?.id === theirs.id)?.instead).toBe(technical.name);
    expect(covering.map((c) => c.name)).toEqual([technical.name]);
  });
  test("the substitute has it in the same lists as their own", async () => {
    const theirs = await customer(technical);
    await db.insert(tasks).values({ customerId: theirs.id, title: "مهمة", assigneeId: technical.id, dueOn: today });
    await leave(technical, 0, 0, operator);
    const covering = (await actorOf(operator.id)) as Actor;
    expect((await operationsDesk(covering)).mine.map((r) => r.id)).toContain(theirs.id);
    expect((await myTasks(covering)).map((t) => t.customer.id)).toContain(theirs.id);
  });
  test("a substitute with another job reaches the pages of that work, and only for those days", async () => {
    const [away, clerk, head] = (await Promise.all(
      ["accounts", "onboarding", "relationship.manager"].map(actorFor),
    )) as [Actor, Actor, Actor];
    const opens = async () => {
      const now = (await actorOf(clerk.id)) as Actor;
      // Reaching the page gives no right to take more of that work.
      expect(can(now, "slot.claim", { slot: "account_manager" })).toBe(false);
      return visibleNav(now).flatMap((s) => s.pages.map((p) => p.href));
    };
    expect(await opens()).not.toContain("/pipeline/accounts");
    await addLeave(head, { userId: away.id, ...span(0, 1), substituteId: clerk.id, note: null });
    expect(await opens()).toContain("/pipeline/accounts");
    await db.delete(leaves).where(eq(leaves.userId, away.id));
    expect(await opens()).not.toContain("/pipeline/accounts");
  });
  test("whoever stands in for a colleague stays, with or without a substitute of their own", async () => {
    await leave(technical, 1, 3, operator);
    await expect(leave(operator, 2, 2)).rejects.toThrow("نفسه بديل");
    await expect(leave(operator, 2, 2, boss)).rejects.toThrow("نفسه بديل");
    await leave(operator, 4, 4);
  });
  test("a stand-in is not switched off while a colleague counts on them", async () => {
    const mate = await newcomer();
    await leave(technical, 0, 2, mate);
    await expect(disableMember(boss, mate.id)).rejects.toThrow(`بديل ${technical.name}`);
    const [row] = (await listLeaves(boss)).filter((l) => l.person.id === technical.id);
    await cancelLeave(boss, row?.id as string);
    await disableMember(boss, mate.id);
  });
  test("both hear that it was called off, and are not told the old news any more", async () => {
    const mate = await newcomer();
    const away = await newcomer();
    const bell = async (a: Actor) => (await needsYou(a)).map((x) => x.title);
    await leave(away, 2, 4, mate);
    expect((await bell(mate)).join()).toContain(`إنت بديل ${away.name}`);
    const [row] = (await listLeaves(boss)).filter((l) => l.person.id === away.id);
    await cancelLeave(boss, row?.id as string);
    expect(await bell(mate)).toEqual([expect.stringMatching(`إجازة ${away.name}.*اتلغت`)]);
    expect(await bell(away)).toEqual([expect.stringMatching("لغى إجازتك")]);
    await db.insert(leaves).values({ userId: away.id, substituteId: mate.id, ...span(-1, 3) });
    const [begun] = (await listLeaves(boss)).filter((l) => l.person.id === away.id);
    await cancelLeave(boss, begun?.id as string);
    expect((await bell(mate)).join()).toContain("خلصت بدري");
    expect((await bell(away)).join()).toContain("أنهى إجازتك");
  });
  test("one that began keeps the days that were taken", async () => {
    await db.insert(leaves).values({ userId: technical.id, ...span(-3, 3) });
    const [row] = (await listLeaves(boss)).filter((l) => l.person.id === technical.id);
    await cancelLeave(boss, row?.id as string);
    const [kept] = await db.select().from(leaves).where(eq(leaves.userId, technical.id));
    expect(kept?.endsOn).toBe(addDays(today, -1));
  });
  test("what makes no sense is refused", async () => {
    await expect(leave(technical, 2, 1)).rejects.toThrow("بعد أول يوم");
    await expect(leave(technical, -5, -2)).rejects.toThrow("خلصت");
    await expect(leave(technical, 0, 1, technical)).rejects.toThrow("حد تاني");
    await expect(leave(technical, 0, 1, seller)).rejects.toThrow("نفس القسم");
    await leave(technical, 0, 3);
    await expect(leave(technical, 2, 5)).rejects.toThrow("متسجّلة");
    await expect(leave(operator, 1, 1, technical)).rejects.toThrow("في إجازة وقتها");
  });
  test("a department manager answers only for their own people", async () => {
    await expect(
      addLeave(boss, { userId: seller.id, ...span(0, 1), substituteId: null, note: null }),
    ).rejects.toThrow();
    await expect(
      addLeave(operator, { userId: operator.id, ...span(0, 1), substituteId: null, note: null }),
    ).rejects.toThrow();
  });
});

describe("BR-18: handing out", () => {
  test("a manager gets a proposal that skips whoever is on leave, and it moves only what is still free", async () => {
    const [one, two] = [await customer(), await customer()];
    await leave(operator, 0, 0);
    const { items, people: team } = await proposeShares(boss, { slot: "operations" });
    const ours = items.filter((i) => [one.id, two.id].includes(i.customerId));
    expect(ours).toHaveLength(2);
    expect(team.find((p) => p.id === operator.id)?.away).toBe(true);
    expect(ours.every((i) => i.to && i.to !== operator.id)).toBe(true);
    // Somebody takes one of them before the manager presses the button.
    await db.insert(customerOwners).values({ customerId: two.id, slot: "operations", userId: operator.id });
    const moved = await applyShares(
      boss,
      ours.map(({ customerId, slot, from, to }) => ({ customerId, slot, from, userId: to as string })),
    );
    expect(moved).toBe(1);
    const [kept] = await db.select().from(customerOwners).where(eq(customerOwners.customerId, two.id));
    expect(kept?.userId).toBe(operator.id);
  });
  test("an employee is offered the same ones to take, not to hand out", async () => {
    const free = await customer();
    const of = async (a: Actor) =>
      (await vacancies(a)).find((v) => v.slot === "operations" && v.customers.some((c) => c.id === free.id));
    expect((await of(boss))?.by).toBe("sharing");
    expect((await of(operator))?.by).toBe("claiming");
    expect(await of(seller)).toBeUndefined();
    await expect(proposeShares(operator, { slot: "operations" })).rejects.toThrow();
  });
  test("everything one person holds goes to the others", async () => {
    const leaver = await newcomer();
    const theirs = await customer(leaver);
    const { items } = await proposeShares(boss, { userId: leaver.id });
    expect(items.map((i) => i.customerId)).toEqual([theirs.id]);
    expect(items[0]?.to).not.toBe(leaver.id);
    await expect(proposeShares(boss, { userId: seller.id })).rejects.toThrow();
  });
});

describe("people", () => {
  test("nobody is switched off while customers are still theirs", async () => {
    const leaver = await newcomer();
    const theirs = await customer(leaver);
    await expect(disableMember(boss, leaver.id)).rejects.toThrow("وزّع شغله الأول");
    await db.delete(customerOwners).where(eq(customerOwners.customerId, theirs.id));
    await disableMember(boss, leaver.id);
    expect((await actorOf(leaver.id))?.status).toBe("disabled");
    expect((await listMembers(boss)).find((m) => m.id === leaver.id)?.status).toBe("disabled");
    await enableMember(boss, leaver.id);
    expect((await actorOf(leaver.id))?.status).toBe("active");
  });
  test("a job is not taken away from somebody who is doing it", async () => {
    const worker = await newcomer();
    await customer(worker);
    const change = { userId: worker.id, level: worker.level, departmentId: worker.departmentId };
    await expect(updateMember(boss, { ...change, functions: ["technical"] })).rejects.toThrow("وزّع شغله الأول");
    await updateMember(boss, { ...change, functions: ["technical", "operations"] });
    expect((await actorOf(worker.id))?.functions.sort()).toEqual(["operations", "technical"]);
  });
  test("only the general manager decides who is a manager", async () => {
    const worker = await newcomer();
    const change = { userId: worker.id, departmentId: worker.departmentId, functions: worker.functions };
    await expect(updateMember(boss, { ...change, level: "dept_manager" })).rejects.toThrow();
    await updateMember(gm, { ...change, level: "dept_manager" });
    const promoted = (await actorOf(worker.id)) as Actor;
    expect(promoted.level).toBe("dept_manager");
    expect(can(boss, "user.manage", promoted)).toBe(false);
    await expect(updateMember(gm, { ...change, userId: gm.id, level: "employee" })).rejects.toThrow();
  });
  test("what a person set for themselves is kept side by side", async () => {
    const worker = await newcomer();
    await setPrefs(worker, { tourDone: true });
    await setPrefs(worker, { morningSummary: false });
    expect((await choicesOf(worker)).prefs).toEqual({ tourDone: true, morningSummary: false });
  });
});

describe("invitations", () => {
  const departmentId = () => operator.departmentId as string;
  const address = () => `invite-${Math.random().toString(36).slice(2)}@abdallah-bakhit.com`;
  const find = async (email: string) => (await db.select().from(invitations).where(eq(invitations.email, email)))[0];
  test("once invited and verified, they are in without an approval", async () => {
    const email = address();
    await invite(boss, {
      name: "ضيف",
      email: email.toUpperCase(),
      departmentId: departmentId(),
      functions: ["operations"],
    });
    const [user] = await db.insert(users).values({ name: "ضيف", email, emailVerified: true }).returning();
    people.push(user?.id as string);
    await acceptInvitation(user?.id as string);
    expect(await actorOf(user?.id as string)).toMatchObject({
      status: "active",
      level: "employee",
      functions: ["operations"],
    });
  });
  test("one at a time for an address, and it can be sent again or taken back", async () => {
    const email = address();
    const input = { name: "ضيف", email, departmentId: departmentId(), functions: ["operations" as const] };
    await invite(boss, input);
    await expect(invite(boss, input)).rejects.toThrow("دعوة شغالة");
    const id = (await find(email))?.id as string;
    await db
      .update(invitations)
      .set({ status: "expired", expiresAt: new Date(0) })
      .where(eq(invitations.id, id));
    await resendInvitation(boss, id);
    expect((await find(email))?.expiresAt.getTime()).toBeGreaterThan(Date.now());
    await revokeInvitation(boss, id);
    await expect(resendInvitation(boss, id)).rejects.toThrow();
  });
  test("nobody invites into another department, or somebody who is already here", async () => {
    const input = {
      name: "ضيف",
      email: address(),
      departmentId: seller.departmentId as string,
      functions: ["sales" as const],
    };
    await expect(invite(boss, input)).rejects.toThrow();
    await expect(invite(gm, { ...input, email: seller.email })).rejects.toThrow("متسجّل");
  });
});

test("an address outside the company is invited by the general manager only", async () => {
  const email = `qa.${randomUUID()}@example.com`;
  const input = {
    name: "من بره",
    email,
    departmentId: boss.departmentId as string,
    functions: ["operations" as const],
  };
  await expect(invite(boss, input)).rejects.toThrow("المدير العام بس");
  expect(await db.$count(invitations, eq(invitations.email, email))).toBe(0);
  await invite(gm, input);
  const [made] = await db.select().from(invitations).where(eq(invitations.email, email));
  await expect(resendInvitation(boss, made?.id as string)).rejects.toThrow("المدير العام بس");
  await revokeInvitation(boss, made?.id as string);
});

describe("somebody who was refused", () => {
  test("is in again once they are invited, by who could have accepted them", async () => {
    const refused = async (email: string) => {
      const [user] = await db.insert(users).values({ name: "مرفوض", email, emailVerified: true }).returning();
      const id = user?.id as string;
      people.push(id);
      await rejectApplicant(gm, id);
      return id;
    };
    const outside = `qa.${randomUUID()}@example.com`;
    const id = await refused(outside);
    const input = { name: "راجع", departmentId: boss.departmentId as string, functions: ["operations" as const] };
    await expect(invite(boss, { ...input, email: outside })).rejects.toThrow("المدير العام بس");
    await invite(gm, { ...input, email: outside });
    expect(await actorOf(id)).toMatchObject({ status: "active", level: "employee", functions: ["operations"] });
    await expect(invite(gm, { ...input, email: outside })).rejects.toThrow("متسجّل");
    // Whoever worked here and was switched off comes back from the list of people, not this way.
    await disableMember(boss, id);
    await expect(invite(gm, { ...input, email: outside })).rejects.toThrow("متسجّل");

    const company = `qa.${randomUUID()}@abdallah-bakhit.com`;
    const colleague = await refused(company);
    await invite(boss, { ...input, email: company });
    expect((await actorOf(colleague))?.status).toBe("active");
  });
});

describe("the board", () => {
  test("a manager starts with the customers nobody has", async () => {
    await customer();
    const { work, now } = await dayOf(boss);
    expect(now?.kind).toBe("unowned");
    expect(work.map((w) => w.rank)).toEqual([...work.map((w) => w.rank)].sort((a, b) => b - a));
  });
  test("later takes it off the list, not useful only off the card, and the summary hides on its own", async () => {
    const first = (await dayOf(boss)).work[0]?.key as string;
    await snooze(boss, { key: notNow(first), until: later() });
    await snooze(boss, { key: MORNING, until: later() });
    const skipped = await dayOf(boss);
    expect(skipped.now?.key).not.toBe(first);
    expect(skipped.work.some((w) => w.key === first)).toBe(true);
    expect(skipped.morning).toBe(false);
    await snooze(boss, { key: first, until: later() });
    const later_ = await dayOf(boss);
    expect(later_.work.some((w) => w.key === first)).toBe(false);
    expect(later_.later).toBe(1);
  });
  test("what is finished leaves the list and counts as done", async () => {
    const mine = await customer(operator);
    const [task] = await db
      .insert(tasks)
      .values({ customerId: mine.id, title: "مهمة", assigneeId: operator.id, dueOn: addDays(today, -2) })
      .returning();
    const before = await dayOf(operator);
    expect(before.work.find((w) => w.id === task?.id)?.why).toBe("متأخرة يومين");
    await db
      .update(tasks)
      .set({ doneAt: new Date(), doneBy: operator.id })
      .where(eq(tasks.id, task?.id as string));
    const after = await dayOf(operator);
    expect(after.work.some((w) => w.id === task?.id)).toBe(false);
    expect(after.done).toBe(before.done + 1);
  });
  test("counts a term that runs whatever stage the customer is in, like the company's figures", async () => {
    const running = async () => (await weekOfWork(gm)).find((c) => c.key === "active")?.value;
    const before = (await running()) as number;
    const { id } = await customer();
    const [plan] = await db.select().from(plans).where(eq(plans.key, "monthly"));
    const term = { customerId: id, planId: plan?.id as string, value: 100_000, paidOn: today };
    await db.insert(subscriptions).values(term);
    expect(await running()).toBe(before);
    await db.update(subscriptions).set(span(0, 29)).where(eq(subscriptions.customerId, id));
    expect(await running()).toBe(before + 1);
    expect((await companyFigures(gm, spanOf("month", today))).recurring.now.customers).toBe(before + 1);
    await db.delete(subscriptions).where(eq(subscriptions.customerId, id));
  });
  test("three counters for everyone", async () => {
    for (const a of [gm, boss, operator, seller, viewer]) expect(await weekOfWork(a)).toHaveLength(3);
  });
});

describe("a manager and their team", () => {
  test("sees their own department only", async () => {
    const team = await crew(boss);
    expect(new Set(team.map((m) => m.departmentId))).toEqual(new Set([boss.departmentId]));
    await expect(crew(operator)).rejects.toThrow();
    await expect(workOf(boss, seller.id)).rejects.toThrow();
  });
  test("opening somebody's board is written down once an hour", async () => {
    await db.delete(events).where(and(eq(events.type, "board.viewed"), eq(events.actorId, boss.id)));
    await viewBoard(boss, operator.id);
    await viewBoard(boss, operator.id);
    expect(await db.$count(events, and(eq(events.type, "board.viewed"), eq(events.actorId, boss.id)))).toBe(1);
    for (const [a, id] of [
      [boss, seller.id],
      [viewer, seller.id],
      [operator, technical.id],
    ] as const)
      await expect(viewBoard(a, id)).rejects.toThrow();
  });
  test("a nudge waits until the last one was seen", async () => {
    await nudge(boss, { userId: operator.id, text: null });
    await expect(nudge(boss, { userId: operator.id, text: null })).rejects.toThrow("لسه ما شافش");
    await db.delete(notifications).where(and(eq(notifications.type, "nudge"), eq(notifications.userId, operator.id)));
  });
});

describe("settings", () => {
  test("only the general manager, and every change is written down", async () => {
    await expect(catalog(boss)).rejects.toThrow();
    await expect(setFollowUpAfter(boss, 5)).rejects.toThrow();
    await setFollowUpAfter(gm, 5);
    expect(await followUpAfter()).toBe(5);
    expect((await lastEvent("settings.changed"))?.data).toMatchObject({ what: expect.stringContaining("5 أيام") });
    await db.delete(settings);
    expect(await followUpAfter()).toBe(3);
  });
  test("a list grows, is renamed and reordered, and nothing in it is ever deleted", async () => {
    const name = `خطة ${Math.random()}`;
    const plan = { list: "plans" as const, name, months: 9, perBranch: false };
    await addEntry(gm, plan);
    await expect(addEntry(gm, plan)).rejects.toThrow("موجودة");
    const ids = async () => (await catalog(gm)).plans.map((p) => p.id);
    const id = (await ids()).at(-1) as string;
    expect((await catalog(gm)).plans.at(-1)).toMatchObject({ name, months: 9, active: true });
    await moveEntry(gm, { list: "plans", id, by: -1 });
    expect((await ids()).at(-2)).toBe(id);
    await renameEntry(gm, { list: "plans", id, name: `${name} جديدة` });
    await switchEntry(gm, { list: "plans", id, on: false });
    expect((await catalog(gm)).plans.find((p) => p.id === id)).toMatchObject({ name: `${name} جديدة`, active: false });
    await db.delete(plans).where(eq(plans.id, id));
  });
  test("the last one that is on stays on", async () => {
    const all = (await catalog(gm)).services;
    for (const s of all.slice(1)) await switchEntry(gm, { list: "services", id: s.id, on: false });
    await expect(switchEntry(gm, { list: "services", id: all[0]?.id as string, on: false })).rejects.toThrow(
      "واحد شغال",
    );
    await db.update(services).set({ active: true });
  });
});
