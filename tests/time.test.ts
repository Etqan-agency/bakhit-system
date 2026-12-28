import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "vitest";
import { addDays, cairoDay, formatTime, weekOf } from "@/lib/dates";
import type { Actor } from "@/lib/policy";
import { can } from "@/lib/policy";
import { askedWeek, cairoAt, cairoTime, formatClock, formatSpan, shiftSpan } from "@/lib/time";
import { db, pool } from "@/server/db";
import {
  activities,
  customerOwners,
  customers,
  events,
  notifications,
  shifts,
  tasks,
  timeEntries,
  userFunctions,
  users,
} from "@/server/db/schema";
import { finishTask } from "@/server/domain/operations";
import { actorOf, disableMember } from "@/server/domain/people";
import {
  clockOf,
  closeForgotten,
  correctShift,
  endShift,
  removeShift,
  spentOn,
  startShift,
  startTimer,
  stopTimer,
  teamWeek,
  weekOfPerson,
} from "@/server/domain/time";
import { actorFor } from "./actor";

let gm: Actor;
let boss: Actor;
let otherBoss: Actor;
let operator: Actor;
let viewer: Actor;
beforeAll(async () => {
  [gm, boss, otherBoss, operator, viewer] = (await Promise.all(
    ["gm", "operations.manager", "sales.manager", "operations", "viewer"].map(actorFor),
  )) as [Actor, Actor, Actor, Actor, Actor];
});
afterAll(() => pool.end());

let people: string[] = [];
let made: string[] = [];
afterEach(async () => {
  if (made.length) await db.delete(timeEntries).where(inArray(timeEntries.customerId, made));
  if (people.length) {
    await db.delete(shifts).where(inArray(shifts.userId, people));
    await db.delete(customerOwners).where(inArray(customerOwners.userId, people));
    await db.update(users).set({ status: "disabled" }).where(inArray(users.id, people));
  }
  if (made.length) await db.update(customers).set({ stage: "done" }).where(inArray(customers.id, made));
  people = [];
  made = [];
});

async function newcomer() {
  const [row] = await db
    .insert(users)
    .values({
      name: "موظف وقت",
      email: `time-${Math.random().toString(36).slice(2)}@abdallah-bakhit.com`,
      emailVerified: true,
      status: "active",
      departmentId: operator.departmentId,
      approvedAt: new Date(),
    })
    .returning();
  if (!row) throw new Error("not created");
  people.push(row.id);
  await db.insert(userFunctions).values({ userId: row.id, function: "operations" });
  return (await actorOf(row.id)) as Actor;
}
async function customer(owner: Actor) {
  const [row] = await db
    .insert(customers)
    .values({ name: `وقت ${Math.random()}`, stage: "operations" })
    .returning();
  if (!row) throw new Error("not created");
  made.push(row.id);
  await db.insert(customerOwners).values({ customerId: row.id, slot: "operations", userId: owner.id });
  return row.id;
}
const task = async (customerId: string) => {
  const [row] = await db.insert(tasks).values({ customerId, title: "تصوير الفرع" }).returning();
  if (!row) throw new Error("not created");
  return row.id;
};
const shiftsOf = (who: Actor) => db.select().from(shifts).where(eq(shifts.userId, who.id)).orderBy(shifts.startedAt);
const entriesOf = (who: Actor) =>
  db.select().from(timeEntries).where(eq(timeEntries.userId, who.id)).orderBy(timeEntries.startedAt);
const running = (who: Actor) =>
  db.$count(timeEntries, and(eq(timeEntries.userId, who.id), isNull(timeEntries.endedAt)));
const toldOf = (who: Actor) => db.select().from(notifications).where(eq(notifications.userId, who.id));
const lastEvent = async (type: string) =>
  (await db.select().from(events).where(eq(events.type, type)).orderBy(desc(events.at)).limit(1))[0];
const day = addDays(cairoDay(), -3);
const fix = (by: Actor, who: Actor, more: Partial<Parameters<typeof correctShift>[1]> = {}) =>
  correctShift(by, { userId: who.id, shiftId: null, day, from: "09:00", to: "17:00", reason: "نسي يسجّل", ...more });

describe("clock and calendar", () => {
  test("a Cairo hour is the right moment in winter, in summer and around the change", () => {
    expect(cairoAt("2026-01-15", "09:00").toISOString()).toBe("2026-01-15T07:00:00.000Z");
    expect(cairoAt("2026-07-15", "09:00").toISOString()).toBe("2026-07-15T06:00:00.000Z");
    for (const d of ["2026-04-24", "2026-04-25", "2026-10-30", "2026-10-31"]) {
      expect(cairoTime(cairoAt(d, "12:30"))).toBe("12:30");
      expect(cairoDay(cairoAt(d, "12:30"))).toBe(d);
    }
  });
  test("an end before the start is after midnight", () => {
    const { startedAt, endedAt } = shiftSpan("2026-01-15", "20:00", "01:30");
    expect(endedAt.getTime() - startedAt.getTime()).toBe(5.5 * 3_600_000);
  });
  test("durations and weeks", () => {
    expect([0, 59_000, 60_000, 3_600_000, 12_000_000].map(formatSpan)).toEqual(["0د", "0د", "1د", "1س", "3س 20د"]);
    expect(formatClock(3_661_000)).toBe("1:01:01");
    const now = weekOf(cairoDay());
    for (const bad of [undefined, "x", "2026-99-99", ["a"], addDays(now, 14)]) expect(askedWeek(bad)).toBe(now);
    expect(askedWeek(addDays(now, -4))).toBe(addDays(now, -7));
  });
});

describe("BR-21: one shift and one timer", () => {
  test("pressing it twice, or from two tabs at once, is one shift", async () => {
    const me = await newcomer();
    await Promise.all([startShift(me), startShift(me), startShift(me)]);
    expect(await shiftsOf(me)).toHaveLength(1);
    await Promise.all([endShift(me), endShift(me)]);
    const [only] = await shiftsOf(me);
    expect(only?.endedAt).not.toBeNull();
  });
  test("a break is leaving and starting again, and the day adds up", async () => {
    const me = await newcomer();
    await fix(boss, me, { from: "09:00", to: "13:00" });
    await fix(boss, me, { from: "14:00", to: "17:00" });
    const week = await weekOfPerson(me, me.id, weekOf(day));
    expect(week?.days.find((d) => d.day === day)?.ms).toBe(7 * 3_600_000);
    expect(week?.total).toBe(7 * 3_600_000);
  });
  test("a timer starts the shift, a second one stops the first, and leaving stops both", async () => {
    const me = await newcomer();
    const [a, b] = [await customer(me), await customer(me)];
    await startTimer(me, { customerId: a, taskId: null });
    expect((await clockOf(me)).since).not.toBeNull();
    await startTimer(me, { customerId: b, taskId: null });
    // The one that is running already goes on.
    await startTimer(me, { customerId: b, taskId: null });
    expect(await entriesOf(me)).toHaveLength(2);
    expect((await clockOf(me)).timer?.customer.id).toBe(b);
    await endShift(me);
    expect(await clockOf(me)).toMatchObject({ since: null, timer: null });
    expect(await running(me)).toBe(0);
  });
  test("many at once leave exactly one running", async () => {
    const me = await newcomer();
    const ids = [await customer(me), await customer(me), await customer(me)];
    await Promise.all(ids.map((customerId) => startTimer(me, { customerId, taskId: null })));
    expect(await running(me)).toBe(1);
    await stopTimer(me);
    expect(await running(me)).toBe(0);
    expect((await clockOf(me)).since).not.toBeNull();
  });
  test("finishing a task stops the timer on it, and a finished one cannot be timed", async () => {
    const me = await newcomer();
    const customerId = await customer(me);
    const taskId = await task(customerId);
    await startTimer(me, { customerId, taskId });
    expect((await clockOf(me)).timer?.task).toBe("تصوير الفرع");
    await finishTask(me, { customerId, id: taskId, done: true });
    expect(await running(me)).toBe(0);
    await expect(startTimer(me, { customerId, taskId })).rejects.toThrow("خلصت");
  });
  test("only on a customer of one's own, and a task of that customer", async () => {
    const [me, mate] = [await newcomer(), await newcomer()];
    const [mine, theirs] = [await customer(me), await customer(mate)];
    await expect(startTimer(me, { customerId: theirs, taskId: null })).rejects.toThrow();
    const taskId = await task(theirs);
    await expect(startTimer(me, { customerId: mine, taskId })).rejects.toThrow("مش موجودة");
    expect(await shiftsOf(me)).toHaveLength(0);
  });
  test("a removed task leaves its time with the customer", async () => {
    const me = await newcomer();
    const customerId = await customer(me);
    const taskId = await task(customerId);
    await startTimer(me, { customerId, taskId });
    await db.delete(tasks).where(eq(tasks.id, taskId));
    expect((await entriesOf(me))[0]).toMatchObject({ customerId, taskId: null });
    expect(await spentOn(customerId)).toHaveLength(1);
  });
  test("switching an account off ends its shift", async () => {
    const me = await newcomer();
    await startShift(me);
    await disableMember(gm, me.id);
    expect((await shiftsOf(me))[0]?.endedAt).not.toBeNull();
  });
});

describe("BR-22: corrections", () => {
  test("by whoever leads them, never by themselves or another department", async () => {
    const me = await newcomer();
    await expect(fix(me, me)).rejects.toThrow();
    await expect(fix(otherBoss, me)).rejects.toThrow("مش موجود عندك");
    await expect(fix(viewer, me)).rejects.toThrow();
    await expect(fix(boss, boss)).rejects.toThrow();
    expect(await shiftsOf(me)).toHaveLength(0);
    await fix(boss, me);
    expect(await shiftsOf(me)).toHaveLength(1);
    expect(can(gm, "time.correct", gm)).toBe(true);
  });
  test("is written down with before, after and why, and the person hears", async () => {
    const me = await newcomer();
    await fix(boss, me);
    const [shift] = await shiftsOf(me);
    await fix(boss, me, { shiftId: shift?.id, to: "18:00", reason: "كان عند عميل" });
    const event = await lastEvent("time.corrected");
    expect(event?.actorId).toBe(boss.id);
    const span = (to: string) => `${formatTime(cairoAt(day, "09:00"))} لـ ${formatTime(cairoAt(day, to))}`;
    expect(event?.data).toMatchObject({
      userId: me.id,
      reason: "كان عند عميل",
      before: span("17:00"),
      after: span("18:00"),
    });
    expect((await toldOf(me)).filter((n) => n.type === "time.corrected")).toHaveLength(2);
    await removeShift(boss, { shiftId: shift?.id as string, reason: "متسجّل غلط" });
    expect(await shiftsOf(me)).toHaveLength(0);
    expect((await lastEvent("time.corrected"))?.data).toMatchObject({ after: null });
    await expect(removeShift(boss, { shiftId: shift?.id as string, reason: "تاني" })).rejects.toThrow("مش موجود");
  });
  test("no overlap, nothing in the future, nothing endless", async () => {
    const me = await newcomer();
    await fix(boss, me);
    await expect(fix(boss, me, { from: "16:00", to: "19:00" })).rejects.toThrow("داخل في وقت تاني");
    await fix(boss, me, { from: "17:00", to: "19:00" });
    await expect(fix(boss, me, { day: addDays(cairoDay(), 1) })).rejects.toThrow("لسه ما جاش");
    await expect(fix(boss, me, { day: addDays(day, -2), from: "09:00", to: "08:00" })).rejects.toThrow("16 ساعة");
    const both = await Promise.allSettled([1, 2].map(() => fix(boss, me, { day: addDays(day, -1) })));
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
  test("missing time may follow in the minute the last stretch ended, and nothing is counted twice", async () => {
    const me = await newcomer();
    const ended = new Date(cairoAt(day, "13:16").getTime() + 30_000);
    await db.insert(shifts).values({ userId: me.id, startedAt: cairoAt(day, "09:33"), endedAt: ended });
    await expect(fix(boss, me, { from: "13:15", to: "13:40" })).rejects.toThrow("متسجّل");
    await fix(boss, me, { from: "13:16", to: "13:40" });
    const [, added] = await shiftsOf(me);
    expect(added).toMatchObject({ startedAt: ended, endedAt: cairoAt(day, "13:40") });
    // Saving it again without a change keeps it.
    await fix(boss, me, { shiftId: added?.id, from: "13:16", to: "13:40" });
    expect((await shiftsOf(me))[1]).toMatchObject({ startedAt: ended });
  });
  test("the time on customers never stays longer than the shift it was in", async () => {
    const me = await newcomer();
    const customerId = await customer(me);
    const at = (hour: string) => cairoAt(day, hour);
    await db.insert(shifts).values({ userId: me.id, startedAt: at("09:00"), endedAt: at("14:00") });
    const spell = (from: string, to: string) => ({ userId: me.id, customerId, startedAt: at(from), endedAt: at(to) });
    await db.insert(timeEntries).values([spell("09:05", "09:20"), spell("09:30", "13:50"), spell("13:55", "14:00")]);
    const shiftId = (await shiftsOf(me))[0]?.id as string;
    const minutes = async () => {
      const [of] = (await spentOn(customerId)).filter((p) => p.id === me.id);
      const week = await weekOfPerson(boss, me.id, weekOf(day));
      expect((week?.timed ?? 0) / 60_000).toBeCloseTo((of?.ms ?? 0) / 60_000);
      return Math.round((of?.ms ?? 0) / 60_000);
    };
    expect(await minutes()).toBe(15 + 260 + 5);
    await fix(boss, me, { shiftId, from: "09:00", to: "10:00" });
    expect(await minutes()).toBe(15 + 30);
    // The rest of the day after a break: what was counted then is back.
    await fix(boss, me, { from: "11:00", to: "14:00" });
    expect(await minutes()).toBe(15 + 30 + 170 + 5);
    await removeShift(boss, { shiftId, reason: "متسجّل غلط" });
    expect(await minutes()).toBe(170 + 5);
    await fix(boss, me, { from: "09:00", to: "10:00" });
    expect(await minutes()).toBe(15 + 30 + 170 + 5);
  });
  test("a shift of somebody else is not reached through one's own people", async () => {
    const [me, mate] = [await newcomer(), await newcomer()];
    await fix(boss, mate);
    const [theirs] = await shiftsOf(mate);
    await expect(fix(boss, me, { shiftId: theirs?.id })).rejects.toThrow("مش موجود");
  });
});

describe("BR-23: whoever forgot to leave", () => {
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);
  test("ends at the last thing they did, asks for a look, and only once", async () => {
    const me = await newcomer();
    const customerId = await customer(me);
    await db.insert(shifts).values({ userId: me.id, startedAt: hoursAgo(20) });
    await db.insert(timeEntries).values({ userId: me.id, customerId, startedAt: hoursAgo(18) });
    const last = hoursAgo(13);
    await db.insert(activities).values({ customerId, actorId: me.id, type: "note", body: "آخر حاجة", at: last });
    await Promise.all([closeForgotten(), closeForgotten()]);
    const [shift] = await shiftsOf(me);
    expect(shift).toMatchObject({ endedAt: last, forgotten: true });
    expect((await entriesOf(me))[0]?.endedAt).toEqual(last);
    expect((await toldOf(me)).filter((n) => n.type === "time.forgotten")).toHaveLength(1);
    const row = async () =>
      (await teamWeek(boss, weekOf(cairoDay(hoursAgo(20))))).people.find((p) => p.id === me.id)?.forgotten;
    expect(await row()).toBe(1);
    // Looking at it and saving settles it.
    const from = cairoTime(shift?.startedAt as Date);
    const started = cairoDay(shift?.startedAt);
    await fix(boss, me, { shiftId: shift?.id, day: started, from, to: cairoTime(last) });
    expect(await row()).toBe(0);
  });
  test("what was done after the limit does not hide what was done before it", async () => {
    const me = await newcomer();
    const customerId = await customer(me);
    await db.insert(shifts).values({ userId: me.id, startedAt: hoursAgo(15) });
    const last = hoursAgo(5);
    const did = (at: Date) => ({ customerId, actorId: me.id, type: "note" as const, body: "حركة", at });
    await db.insert(activities).values([did(last), did(hoursAgo(0.5))]);
    await closeForgotten();
    expect((await shiftsOf(me))[0]).toMatchObject({ endedAt: last, forgotten: true });
  });
  test("nothing done since: a minute, so the day still shows", async () => {
    const me = await newcomer();
    await db.insert(shifts).values({ userId: me.id, startedAt: hoursAgo(30) });
    await closeForgotten();
    const [shift] = await shiftsOf(me);
    expect((shift?.endedAt?.getTime() ?? 0) - (shift?.startedAt.getTime() ?? 0)).toBe(60_000);
  });
  test("a long day is left alone", async () => {
    const me = await newcomer();
    await db.insert(shifts).values({ userId: me.id, startedAt: hoursAgo(12) });
    await closeForgotten();
    expect((await shiftsOf(me))[0]?.endedAt).toBeNull();
  });
});

describe("who sees whose hours", () => {
  test("oneself and those above, nobody beside", async () => {
    const [me, mate] = [await newcomer(), await newcomer()];
    const week = weekOf(cairoDay());
    expect(await weekOfPerson(me, me.id, week)).toMatchObject({ correctable: false });
    expect(await weekOfPerson(mate, me.id, week)).toBeNull();
    expect(await weekOfPerson(viewer, me.id, week)).toBeNull();
    expect(await weekOfPerson(otherBoss, me.id, week)).toBeNull();
    expect(await weekOfPerson(boss, me.id, week)).toMatchObject({ correctable: true });
  });
  test("a manager's team is their department, the general manager's is everybody", async () => {
    const me = await newcomer();
    const week = weekOf(cairoDay());
    await expect(teamWeek(me, week)).rejects.toThrow();
    await expect(teamWeek(viewer, week)).rejects.toThrow();
    const ids = async (a: Actor) => (await teamWeek(a, week)).people.map((p) => p.id);
    expect(await ids(boss)).toContain(me.id);
    expect(await ids(otherBoss)).not.toContain(me.id);
    expect(await ids(gm)).toEqual(expect.arrayContaining([me.id, otherBoss.id]));
  });
});
