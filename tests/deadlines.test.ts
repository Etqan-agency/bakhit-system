import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "vitest";
import { addDays, cairoDay } from "@/lib/dates";
import { DEFAULT_RULES, deadlineRules, readRules } from "@/lib/deadline-rules";
import { formatWorkTime, isWorkTime, levelOf, workingTime } from "@/lib/deadlines";
import type { Slot, Stage } from "@/lib/labels";
import type { Actor } from "@/lib/policy";
import { cairoAt } from "@/lib/time";
import { db, pool } from "@/server/db";
import {
  customerOwners,
  customers,
  deals,
  escalations,
  events,
  issues,
  leaves,
  notifications,
  onboardings,
  settings,
  tasks,
} from "@/server/db/schema";
import { logUpdate } from "@/server/domain/customer-file";
import { deadlineSettings, escalate, lateFor, setDeadlines } from "@/server/domain/deadlines";
import { actorFor } from "./actor";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const OFF = DEFAULT_RULES.off;

describe("BR-25: only the days somebody works", () => {
  // 1 October 2026 is a Thursday. Summer time ends in the night to 30 October.
  const at = (day: string, time: string) => cairoAt(day, time);
  test("the weekend does not count", () => {
    expect(workingTime(at("2026-10-01", "15:00"), at("2026-10-04", "10:00"), OFF)).toBe(19 * HOUR);
    expect(workingTime(at("2026-10-02", "09:00"), at("2026-10-03", "21:00"), OFF)).toBe(0);
    expect(workingTime(at("2026-10-02", "09:00"), at("2026-10-03", "21:00"), [])).toBe(36 * HOUR);
    expect(workingTime(at("2026-10-04", "10:00"), at("2026-10-18", "10:00"), OFF)).toBe(10 * DAY);
    expect(workingTime(at("2026-10-05", "10:00"), at("2026-10-04", "10:00"), OFF)).toBe(0);
  });
  test("a day is a day when the clocks change", () => {
    expect(workingTime(at("2026-10-29", "10:00"), at("2026-11-01", "10:00"), OFF)).toBe(DAY);
  });
  test("adds up the same as going hour by hour", () => {
    const from = at("2026-01-07", "13:00");
    for (let h = 0; h < 24 * 16; h += 7) {
      const to = new Date(from.getTime() + h * HOUR);
      let slow = 0;
      for (let i = 0; i < h; i++) {
        const day = new Date(`${cairoDay(new Date(from.getTime() + i * HOUR))}T00:00Z`).getUTCDay();
        if (!OFF.includes(day)) slow += HOUR;
      }
      expect(workingTime(from, to, OFF)).toBe(slow);
    }
  });
  test("nobody is told at night or on a day off", () => {
    expect(isWorkTime(at("2026-10-01", "08:00"), OFF)).toBe(true);
    expect(isWorkTime(at("2026-10-01", "07:59"), OFF)).toBe(false);
    expect(isWorkTime(at("2026-10-01", "20:00"), OFF)).toBe(false);
    expect(isWorkTime(at("2026-10-02", "11:00"), OFF)).toBe(false);
  });
  test("the two steps, and no limit at all", () => {
    expect([DAY - 1, DAY, 2 * DAY - 1, 2 * DAY].map((w) => levelOf(w, 1))).toEqual([0, 1, 1, 2]);
    expect(levelOf(99 * DAY, 0)).toBe(0);
    expect([HOUR / 2, 5 * HOUR, 2 * DAY, 11 * DAY].map(formatWorkTime)).toEqual([
      "ساعة",
      "5 ساعات",
      "يومين شغل",
      "11 يوم شغل",
    ]);
  });
  test("what is stored may be old or broken", () => {
    expect(readRules(null)).toEqual(DEFAULT_RULES);
    expect(readRules({ days: { task: 9 }, off: [5] })).toEqual({ days: { ...DEFAULT_RULES.days, task: 9 }, off: [5] });
    expect(readRules({ days: { task: -4 } })).toEqual(DEFAULT_RULES);
    expect(deadlineRules.safeParse({ ...DEFAULT_RULES, off: [0, 1, 2, 3, 4, 5, 6] }).success).toBe(false);
  });
});

let gm: Actor;
let salesBoss: Actor;
let opsBoss: Actor;
let seller: Actor;
let operator: Actor;
beforeAll(async () => {
  [gm, salesBoss, opsBoss, seller, operator] = (await Promise.all(
    ["gm", "sales.manager", "operations.manager", "sales", "operations"].map(actorFor),
  )) as [Actor, Actor, Actor, Actor, Actor];
});
afterAll(() => pool.end());

/** The next Wednesday at eleven: three working days before it, whatever today is */
const wednesday = (() => {
  let day = cairoDay();
  while (new Date(day).getUTCDay() !== 3) day = addDays(day, 1);
  return day;
})();
const now = cairoAt(wednesday, "11:00");
const back = (days: number) => cairoAt(addDays(wednesday, -days), "10:00");

const made: string[] = [];
let away: string[] = [];
afterEach(async () => {
  await db.delete(notifications).where(eq(notifications.type, "deadline.passed"));
  await db.delete(escalations);
  await db.delete(settings).where(eq(settings.key, "deadlines"));
  if (away.length) await db.delete(leaves).where(inArray(leaves.id, away));
  if (made.length) await db.update(customers).set({ stage: "done" }).where(inArray(customers.id, made));
  made.length = 0;
  away = [];
});

async function add(stage: Stage, since: Date, owners: Partial<Record<Slot, Actor>> = {}, given = since) {
  const [row] = await db
    .insert(customers)
    .values({ name: `متأخر ${Math.random()}`, stage, stageSince: since, createdAt: since })
    .returning();
  if (!row) throw new Error("not created");
  made.push(row.id);
  const slots = Object.entries(owners).map(([slot, actor]) => ({
    customerId: row.id,
    slot: slot as Slot,
    userId: actor.id,
    assignedAt: given,
  }));
  if (slots.length) await db.insert(customerOwners).values(slots);
  if (stage === "sales") await db.insert(deals).values({ customerId: row.id, createdAt: since });
  return row.id;
}
const lateOf = async (actor: Actor, id: string, at = now) =>
  (await lateFor(actor, at)).late.filter((l) => l.customer.id === id).map((l) => [l.kind, l.level]);
const told = async (actor: Actor) =>
  (
    await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, actor.id), eq(notifications.type, "deadline.passed")))
      .orderBy(desc(notifications.createdAt))
  ).map((n) => ({ customerId: n.customerId, important: n.important, data: n.data }));
const open = (id: string) =>
  db
    .select()
    .from(escalations)
    .where(and(eq(escalations.customerId, id), isNull(escalations.resolvedAt)));

describe("what is late", () => {
  test("a customer nobody has: seen by the department that has to take them, and by the general manager", async () => {
    const id = await add("sales", back(1));
    expect(await lateOf(salesBoss, id)).toEqual([["owner", 1]]);
    expect(await lateOf(gm, id)).toEqual([["owner", 1]]);
    expect(await lateOf(opsBoss, id)).toEqual([]);
    expect(await lateOf(gm, await add("sales", back(0)))).toEqual([]);
    await expect(lateFor(seller, now)).rejects.toThrow();
  });
  test("whoever left the customer yesterday is not counted since last month", async () => {
    const id = await add("sales", back(30));
    await db.insert(events).values({
      type: "customer.released",
      customerId: id,
      at: back(0),
      data: { slot: "sales", from: "حد", by: null },
    });
    expect(await lateOf(gm, id)).toEqual([]);
  });
  test("the first contact counts from the day the seller got them, and ends with it", async () => {
    const id = await add("sales", back(20), { sales: seller }, back(0));
    expect(await lateOf(gm, id)).toEqual([]);
    const old = await add("sales", back(1), { sales: seller });
    expect(await lateOf(salesBoss, old)).toEqual([["contact", 1]]);
    await logUpdate(seller, { customerId: old, type: "call", body: "كلمته" });
    expect(await lateOf(salesBoss, old)).toEqual([]);
  });
  test("onboarding, issues and tasks, each with its own limit", async () => {
    const setup = await add("onboarding", back(14), { onboarding: operator });
    await db.insert(onboardings).values({ customerId: setup, column: "in_progress", createdAt: back(14) });
    expect(await lateOf(gm, setup)).toEqual([["onboarding", 1]]);

    const id = await add("one_time", back(14), { operations: operator, technical: operator });
    const issue = { customerId: id, specialistId: operator.id, createdAt: back(1) };
    await db.insert(issues).values([
      { ...issue, type: "suspension", title: "متعلّق" },
      { ...issue, type: "verification", title: "توثيق" },
    ]);
    await db.insert(tasks).values([
      { customerId: id, assigneeId: operator.id, title: "قديمة", dueOn: addDays(wednesday, -3) },
      { customerId: id, assigneeId: operator.id, title: "امبارح", dueOn: addDays(wednesday, -1) },
    ] as never);
    expect((await lateOf(opsBoss, id)).sort()).toEqual([
      ["suspension", 1],
      ["task", 1],
    ]);
  });
});

describe("BR-24: who hears about it", () => {
  test("the owner and their manager once, then the general manager, and nobody after it was done", async () => {
    await escalate(now);
    const [before, bossBefore] = [await told(gm), (await told(salesBoss)).length];
    const id = await add("sales", back(1), { sales: seller });
    expect(await escalate(now)).toEqual({ raised: 1, settled: 0 });
    expect(await escalate(now)).toEqual({ raised: 0, settled: 0 });
    expect(await told(gm)).toHaveLength(before.length);
    expect(await told(salesBoss)).toHaveLength(bossBefore + 1);
    const mine = (await told(seller)).find((n) => n.customerId === id);
    expect(mine).toMatchObject({ important: false, data: { who: null, leads: false } });
    expect((await told(salesBoss)).find((n) => n.customerId === id)?.data).toMatchObject({ who: seller.name });

    // The next working day it is past twice the limit.
    const next = new Date(now.getTime() + DAY);
    await escalate(next);
    expect((await open(id))[0]?.level).toBe(2);
    const boss = await told(gm);
    expect(boss).toHaveLength(before.length + 1);
    expect(boss[0]?.important).toBe(true);
    await escalate(next);
    expect(await told(gm)).toHaveLength(before.length + 1);

    await db.update(deals).set({ lastContactAt: next, column: "follow_up" }).where(eq(deals.customerId, id));
    await escalate(next);
    expect(await open(id)).toEqual([]);
    expect(await db.$count(events, and(eq(events.customerId, id), eq(events.type, "deadline.passed")))).toBe(1);
  });
  test("several at once are one line in the bell", async () => {
    await escalate(now);
    await db.delete(notifications).where(eq(notifications.type, "deadline.passed"));
    await add("sales", back(1), { sales: seller });
    await add("sales", back(1), { sales: seller });
    await escalate(now);
    expect(await told(salesBoss)).toMatchObject([{ customerId: null, data: { what: "حاجتين", waited: null } }]);
    expect(await told(seller)).toHaveLength(1);
  });
  test("a manager who is late: the general manager is next", async () => {
    await escalate(now);
    const id = await add("sales", back(1), { sales: salesBoss });
    await escalate(now);
    expect((await told(gm)).some((n) => n.customerId === id)).toBe(true);
    expect((await told(salesBoss)).filter((n) => n.customerId === id)).toHaveLength(1);
  });
  test("whoever stands in hears it as well", async () => {
    const [leave] = await db
      .insert(leaves)
      .values({
        userId: seller.id,
        startsOn: addDays(wednesday, -1),
        endsOn: addDays(wednesday, 1),
        substituteId: operator.id,
        createdBy: gm.id,
      } as never)
      .returning();
    away = [leave?.id as string];
    await escalate(now);
    const id = await add("sales", back(1), { sales: seller });
    await escalate(now);
    const all = await db
      .select({ userId: notifications.userId })
      .from(notifications)
      .where(and(eq(notifications.customerId, id), eq(notifications.type, "deadline.passed")));
    expect(all.map((n) => n.userId)).toContain(operator.id);
  });
  test("two at the same time tell it once", async () => {
    const id = await add("sales", back(1), { sales: seller });
    await Promise.all([escalate(now), escalate(now)]);
    expect(await open(id)).toHaveLength(1);
    expect(await told(salesBoss)).toHaveLength(1);
  });
  test("nothing on a day off", async () => {
    const id = await add("sales", back(1), { sales: seller });
    await escalate(new Date(now.getTime() + 2 * DAY));
    expect(await open(id)).toEqual([]);
  });
});

describe("the limits", () => {
  test("only the general manager moves them, it is written down, and it counts from then on", async () => {
    const id = await add("sales", back(1), { sales: seller });
    await escalate(now);
    expect(await open(id)).toHaveLength(1);
    const rules = { ...DEFAULT_RULES, days: { ...DEFAULT_RULES.days, contact: 0 } };
    await expect(setDeadlines(salesBoss, rules)).rejects.toThrow();
    const count = () => db.$count(events, eq(events.type, "settings.changed"));
    const before = await count();
    await setDeadlines(gm, rules);
    await setDeadlines(gm, rules);
    expect(await count()).toBe(before + 1);
    expect(await deadlineSettings()).toEqual(rules);
    expect(await lateOf(gm, id)).toEqual([]);
    await escalate(now);
    expect(await open(id)).toEqual([]);
  });
});
