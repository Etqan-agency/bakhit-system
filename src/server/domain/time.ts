import { and, asc, desc, eq, exists, gt, gte, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { type AnyPgColumn, alias } from "drizzle-orm/pg-core";
import { addDays, cairoDay, formatTime, startOf } from "@/lib/dates";
import { type Actor, can } from "@/lib/policy";
import { LONGEST_SHIFT, shiftSpan, weekDays, weekRange } from "@/lib/time";
import { db, type Tx } from "../db";
import { activities, customers, events, leaves, messages, shifts, tasks, timeEntries, users } from "../db/schema";
import { assertCan, DomainError } from "../errors";
import { recordEvent } from "../events/record";
import { announce } from "../live";
import { changeCustomer } from "./customers";
import { notify } from "./notices";

/** A shift belongs to the day it began, also when it ends after midnight. */
const dayOfShift = (s: { startedAt: Date }) => cairoDay(s.startedAt);
const length = (s: { startedAt: Date; endedAt: Date | null }, now = Date.now()) =>
  (s.endedAt?.getTime() ?? now) - s.startedAt.getTime();

// ---------- one's own clock ----------

/** The clock in the bar: at work since when, how much today before that, and what is being timed. */
export async function clockOf(actor: Actor) {
  const [today, [timer]] = await Promise.all([
    db
      .select({ startedAt: shifts.startedAt, endedAt: shifts.endedAt })
      .from(shifts)
      .where(and(eq(shifts.userId, actor.id), or(isNull(shifts.endedAt), gte(shifts.startedAt, startOf(cairoDay()))))),
    db
      .select({
        startedAt: timeEntries.startedAt,
        customer: { id: customers.id, name: customers.name },
        task: tasks.title,
        taskId: timeEntries.taskId,
      })
      .from(timeEntries)
      .innerJoin(customers, eq(customers.id, timeEntries.customerId))
      .leftJoin(tasks, eq(tasks.id, timeEntries.taskId))
      .where(and(eq(timeEntries.userId, actor.id), isNull(timeEntries.endedAt))),
  ]);
  return {
    since: today.find((s) => !s.endedAt)?.startedAt ?? null,
    /** today's finished stretches, in milliseconds */
    before: today.reduce((sum, s) => sum + (s.endedAt ? length(s) : 0), 0),
    timer: timer ?? null,
  };
}
export type Clock = Awaited<ReturnType<typeof clockOf>>;

/** One change to somebody's time at a time: two tabs, or a press that came twice, wait for each other. */
async function lock(tx: Tx, userId: string) {
  const [person] = await tx.select().from(users).where(eq(users.id, userId)).for("no key update");
  return person;
}
/** Only their own screens show the clock. */
const tick = (tx: Tx, userId: string) => announce(tx, { k: "needs", to: [userId] });
const open = async (tx: Tx, userId: string) =>
  (
    await tx
      .select()
      .from(shifts)
      .where(and(eq(shifts.userId, userId), isNull(shifts.endedAt)))
  )[0];

const begin = async (tx: Tx, userId: string, at: Date) => {
  if (!(await open(tx, userId))) await tx.insert(shifts).values({ userId, startedAt: at });
};
const stop = (tx: Tx, userId: string, at: Date) =>
  tx
    .update(timeEntries)
    // One that began later than that never happened.
    .set({ endedAt: sql`greatest(${at.toISOString()}::timestamptz, ${timeEntries.startedAt})` })
    .where(and(eq(timeEntries.userId, userId), isNull(timeEntries.endedAt)));

/** BR-21: one at a time. Pressing it twice is the same as once. */
export const startShift = (actor: Actor) =>
  db.transaction(async (tx) => {
    assertCan(actor, "time.track");
    await lock(tx, actor.id);
    await begin(tx, actor.id, new Date());
    await tick(tx, actor.id);
  });

/** Leaving, for good or for a break. Whatever was being timed stops with it. */
export const endShift = (actor: Actor) =>
  db.transaction(async (tx) => {
    assertCan(actor, "time.track");
    await lock(tx, actor.id);
    await leave(tx, actor.id);
  });
/** Also for an account that is switched off while its clock runs */
export async function leave(tx: Tx, userId: string) {
  const shift = await open(tx, userId);
  if (!shift) return;
  const now = new Date();
  await stop(tx, userId, now);
  await tx
    .update(shifts)
    .set({ endedAt: sql`greatest(${now.toISOString()}::timestamptz, ${shifts.startedAt} + interval '1 second')` })
    .where(eq(shifts.id, shift.id));
  await tick(tx, userId);
}

/** BR-21: the one that was running stops by itself. Whoever was not at work yet is from now on. */
export const startTimer = (actor: Actor, { customerId, taskId }: { customerId: string; taskId: string | null }) =>
  changeCustomer(actor, customerId, "customer.update", async (tx) => {
    assertCan(actor, "time.track");
    await lock(tx, actor.id);
    if (taskId) {
      const [task] = await tx
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, taskId), eq(tasks.customerId, customerId)));
      if (!task) throw new DomainError("المهمة دي مش موجودة.");
      if (task.doneAt) throw new DomainError("المهمة دي خلصت خلاص.");
    }
    const now = new Date();
    const same = await tx.$count(
      timeEntries,
      and(
        eq(timeEntries.userId, actor.id),
        isNull(timeEntries.endedAt),
        eq(timeEntries.customerId, customerId),
        taskId ? eq(timeEntries.taskId, taskId) : isNull(timeEntries.taskId),
      ),
    );
    if (same) return;
    await begin(tx, actor.id, now);
    await stop(tx, actor.id, now);
    await tx.insert(timeEntries).values({ userId: actor.id, customerId, taskId, startedAt: now });
    await tick(tx, actor.id);
  });

export const stopTimer = (actor: Actor) =>
  db.transaction(async (tx) => {
    await lock(tx, actor.id);
    await stop(tx, actor.id, new Date());
    await tick(tx, actor.id);
  });

/** A task that is done takes no more time, whoever was on it. In the transaction that finishes it. */
export async function stopTimersOn(tx: Tx, taskId: string) {
  const stopped = await tx
    .update(timeEntries)
    .set({ endedAt: sql`greatest(now(), ${timeEntries.startedAt})` })
    .where(and(eq(timeEntries.taskId, taskId), isNull(timeEntries.endedAt)))
    .returning({ userId: timeEntries.userId });
  if (stopped.length) await announce(tx, { k: "needs", to: stopped.map((s) => s.userId) });
}

// ---------- what was forgotten ----------

/** Past this a shift is not work any more. Late enough for whoever stays into the night. */
const FORGOTTEN_AFTER = 14 * 3_600_000;
/** BR-23: ends at the last thing the person did here, which is the latest moment anybody can vouch for. */
export async function closeForgotten(now = new Date()) {
  const old = await db
    .select({ id: shifts.id, userId: shifts.userId })
    .from(shifts)
    .where(and(isNull(shifts.endedAt), lt(shifts.startedAt, new Date(now.getTime() - FORGOTTEN_AFTER))));
  let closed = 0;
  for (const { id, userId } of old) {
    await db.transaction(async (tx) => {
      const person = await lock(tx, userId);
      const shift = await open(tx, userId);
      if (!person || shift?.id !== id) return;
      const from = shift.startedAt.toISOString();
      const to = new Date(shift.startedAt.getTime() + FORGOTTEN_AFTER).toISOString();
      // In each of them, not over their latest: one thing done after the limit would hide everything before it.
      const during = (at: AnyPgColumn) => sql`${at} > ${from}::timestamptz and ${at} < ${to}::timestamptz`;
      const { rows } = await tx.execute<{ at: string | null }>(sql`select max(at) as at from (
        select max(${events.at}) as at from ${events} where ${events.actorId} = ${userId} and ${during(events.at)}
        union all select max(${activities.at}) from ${activities}
          where ${activities.actorId} = ${userId} and ${during(activities.at)}
        union all select max(${messages.createdAt}) from ${messages}
          where ${messages.authorId} = ${userId} and ${during(messages.createdAt)}
        union all select max(${timeEntries.startedAt}) from ${timeEntries}
          where ${timeEntries.userId} = ${userId} and ${during(timeEntries.startedAt)}
      ) seen`);
      // Nothing after starting: a minute, so the day still shows and asks for a look.
      const endedAt = new Date(
        Math.max(rows[0]?.at ? new Date(rows[0].at).getTime() : 0, shift.startedAt.getTime() + 60_000),
      );
      await stop(tx, userId, endedAt);
      await tx.update(shifts).set({ endedAt, forgotten: true }).where(eq(shifts.id, id));
      const day = dayOfShift(shift);
      const data = { userId, name: person.name, day, at: formatTime(endedAt) };
      await recordEvent(tx, { type: "time.forgotten", actorId: null, data });
      await notify(tx, null, [userId], { type: "time.forgotten", customerId: null, data: { day, at: data.at } });
      closed++;
    });
  }
  return { closed };
}

// ---------- corrections ----------

const describe = (s: { startedAt: Date; endedAt: Date | null }) =>
  s.endedAt ? `${formatTime(s.startedAt)} لـ ${formatTime(s.endedAt)}` : `من ${formatTime(s.startedAt)}`;

export type Correction = {
  userId: string;
  /** null = a stretch that was never recorded */
  shiftId: string | null;
  day: string;
  from: string;
  to: string;
  reason: string;
};
/** BR-22: by whoever leads them, with a reason, and the person hears about it. */
export async function correctShift(actor: Actor, { userId, shiftId, day, from, to, reason }: Correction) {
  const span = shiftSpan(day, from, to);
  if (span.endedAt > new Date()) throw new DomainError("الوقت ده لسه ما جاش.");
  if (length(span) > LONGEST_SHIFT) throw new DomainError("كده أكتر من 16 ساعة ورا بعض. راجع الساعات.");
  await db.transaction(async (tx) => {
    const person = await lock(tx, userId);
    if (!person || !can(actor, "time.read", person)) throw new DomainError("الموظف ده مش موجود عندك.");
    assertCan(actor, "time.correct", person);
    const [before] = shiftId
      ? await tx
          .select()
          .from(shifts)
          .where(and(eq(shifts.id, shiftId), eq(shifts.userId, userId)))
      : [];
    if (shiftId && !before) throw new DomainError("الوقت ده مش موجود.");
    // Hours are typed in minutes and leaving is kept to the second: 13:16 follows on a shift that ended at 13:16:30.
    const [previous] = await tx
      .select({ endedAt: shifts.endedAt })
      .from(shifts)
      .where(
        and(
          eq(shifts.userId, userId),
          shiftId ? ne(shifts.id, shiftId) : undefined,
          gt(shifts.endedAt, span.startedAt),
          lt(shifts.endedAt, new Date(span.startedAt.getTime() + 60_000)),
          lt(shifts.startedAt, span.startedAt),
        ),
      );
    if (previous?.endedAt) span.startedAt = previous.endedAt;
    const clash = await tx.$count(
      shifts,
      and(
        eq(shifts.userId, userId),
        shiftId ? ne(shifts.id, shiftId) : undefined,
        lt(shifts.startedAt, span.endedAt),
        or(isNull(shifts.endedAt), gt(shifts.endedAt, span.startedAt)),
      ),
    );
    if (clash) throw new DomainError("الوقت ده داخل في وقت تاني متسجّل. عدّل التاني الأول.");
    // A running clock that is given an end stops with it.
    if (before && !before.endedAt) await stop(tx, userId, new Date());
    const values = { ...span, forgotten: false, correctedBy: actor.id };
    if (shiftId) await tx.update(shifts).set(values).where(eq(shifts.id, shiftId));
    else await tx.insert(shifts).values({ userId, ...values });
    const change = { day, before: before ? describe(before) : null, after: describe(span), reason };
    await tell(tx, actor, person, change);
  });
}
export async function removeShift(actor: Actor, { shiftId, reason }: { shiftId: string; reason: string }) {
  await db.transaction(async (tx) => {
    const [found] = await tx.select({ userId: shifts.userId }).from(shifts).where(eq(shifts.id, shiftId));
    const person = found && (await lock(tx, found.userId));
    if (!person || !can(actor, "time.read", person)) throw new DomainError("الوقت ده مش موجود.");
    assertCan(actor, "time.correct", person);
    const [gone] = await tx.delete(shifts).where(eq(shifts.id, shiftId)).returning();
    if (!gone) return;
    if (!gone.endedAt) await stop(tx, person.id, new Date());
    await tell(tx, actor, person, { day: dayOfShift(gone), before: describe(gone), after: null, reason });
  });
}
type Change = { day: string; before: string | null; after: string | null; reason: string };
async function tell(tx: Tx, actor: Actor, person: { id: string; name: string }, change: Change) {
  await recordEvent(tx, {
    type: "time.corrected",
    actorId: actor.id,
    data: { userId: person.id, name: person.name, ...change },
  });
  await notify(tx, actor, [person.id], {
    type: "time.corrected",
    customerId: null,
    data: { by: actor.name, ...change },
  });
}

// ---------- the week ----------

const corrector = alias(users, "corrector");
/**
 * Nobody works on a customer outside their hours: of what the clock counted, only what lies inside the shifts as they
 * are now. It is cut here and not in the rows, so hours that were corrected by mistake and put right lose nothing.
 */
const worked = db
  .select({
    userId: timeEntries.userId,
    customerId: timeEntries.customerId,
    taskId: timeEntries.taskId,
    /** of the shift, whose day it belongs to */
    startedAt: sql<Date>`${shifts.startedAt}`.as("shift_started_at"),
    seconds: sql<number>`greatest(extract(epoch from
      least(coalesce(${timeEntries.endedAt}, now()), coalesce(${shifts.endedAt}, now()))
      - greatest(${timeEntries.startedAt}, ${shifts.startedAt})), 0)`.as("seconds"),
  })
  .from(timeEntries)
  .innerJoin(
    shifts,
    and(
      eq(shifts.userId, timeEntries.userId),
      or(isNull(timeEntries.endedAt), lt(shifts.startedAt, timeEntries.endedAt)),
      or(isNull(shifts.endedAt), gt(shifts.endedAt, timeEntries.startedAt)),
    ),
  )
  .as("worked");
const spent = sql<number>`coalesce(sum(${worked.seconds}), 0) * 1000`;

/** One person's week, day by day, and what it went on. Their own, or that of somebody they lead. */
export async function weekOfPerson(actor: Actor, userId: string, sunday: string) {
  const [person] = await db.select().from(users).where(eq(users.id, userId));
  if (!person || !can(actor, "time.read", person)) return null;
  const { from, to } = weekRange(sunday);
  const [found, on, away] = await Promise.all([
    db
      .select({
        id: shifts.id,
        startedAt: shifts.startedAt,
        endedAt: shifts.endedAt,
        forgotten: shifts.forgotten,
        correctedBy: corrector.name,
      })
      .from(shifts)
      .leftJoin(corrector, eq(corrector.id, shifts.correctedBy))
      .where(and(eq(shifts.userId, userId), gte(shifts.startedAt, from), lt(shifts.startedAt, to)))
      .orderBy(asc(shifts.startedAt)),
    db
      .select({ customer: { id: customers.id, name: customers.name }, task: tasks.title, ms: spent.mapWith(Number) })
      .from(worked)
      .innerJoin(customers, eq(customers.id, worked.customerId))
      .leftJoin(tasks, eq(tasks.id, worked.taskId))
      .where(and(eq(worked.userId, userId), gte(worked.startedAt, from), lt(worked.startedAt, to)))
      .groupBy(customers.id, tasks.id)
      .orderBy(desc(spent)),
    leavesIn(sunday, [userId]),
  ]);
  const now = Date.now();
  const byCustomer = new Map<
    string,
    { id: string; name: string; ms: number; tasks: { title: string; ms: number }[] }
  >();
  for (const { customer, task, ms } of on) {
    const line = byCustomer.get(customer.id) ?? { ...customer, ms: 0, tasks: [] };
    line.ms += ms;
    if (task) line.tasks.push({ title: task, ms });
    byCustomer.set(customer.id, line);
  }
  return {
    person: { id: person.id, name: person.name },
    correctable: can(actor, "time.correct", person),
    total: found.reduce((n, s) => n + length(s, now), 0),
    timed: on.reduce((n, e) => n + e.ms, 0),
    days: weekDays(sunday).map((day) => {
      const list = found.filter((s) => dayOfShift(s) === day);
      return {
        day,
        ms: list.reduce((n, s) => n + length(s, now), 0),
        away: away.some((l) => l.startsOn <= day && l.endsOn >= day),
        shifts: list,
      };
    }),
    customers: [...byCustomer.values()].sort((a, b) => b.ms - a.ms),
  };
}
export type PersonWeek = NonNullable<Awaited<ReturnType<typeof weekOfPerson>>>;

const leavesIn = (sunday: string, ids: string[]) =>
  ids.length
    ? db
        .select({ userId: leaves.userId, startsOn: leaves.startsOn, endsOn: leaves.endsOn })
        .from(leaves)
        .where(
          and(
            inArray(leaves.userId, ids),
            sql`${leaves.startsOn} <= ${addDays(sunday, 6)}`,
            sql`${leaves.endsOn} >= ${sunday}`,
          ),
        )
    : Promise.resolve([]);

/** "وقت الفريق": everybody this manager leads, whether they recorded anything or not. */
export async function teamWeek(actor: Actor, sunday: string) {
  assertCan(actor, "time.team");
  const { from, to } = weekRange(sunday);
  const people = (
    await db
      .select({ id: users.id, name: users.name, level: users.level, departmentId: users.departmentId })
      .from(users)
      .where(
        and(
          // Whoever left since then still worked that week.
          or(
            eq(users.status, "active"),
            exists(
              db
                .select({ one: sql`1` })
                .from(shifts)
                .where(and(eq(shifts.userId, users.id), gte(shifts.startedAt, from), lt(shifts.startedAt, to))),
            ),
          ),
          actor.level === "gm" ? undefined : eq(users.departmentId, actor.departmentId ?? actor.id),
        ),
      )
      .orderBy(asc(users.name))
  ).filter((p) => can(actor, "time.read", p));
  const ids = people.map((p) => p.id);
  if (!ids.length) return { people: [], customers: [] };
  const [found, timed, away] = await Promise.all([
    db
      .select()
      .from(shifts)
      .where(and(inArray(shifts.userId, ids), gte(shifts.startedAt, from), lt(shifts.startedAt, to)))
      .orderBy(asc(shifts.startedAt)),
    db
      .select({ id: customers.id, name: customers.name, ms: spent.mapWith(Number) })
      .from(worked)
      .innerJoin(customers, eq(customers.id, worked.customerId))
      .where(and(inArray(worked.userId, ids), gte(worked.startedAt, from), lt(worked.startedAt, to)))
      .groupBy(customers.id)
      .orderBy(desc(spent)),
    leavesIn(sunday, ids),
  ]);
  const now = Date.now();
  return {
    people: people.map(({ id, name }) => {
      const own = found.filter((s) => s.userId === id);
      return {
        id,
        name,
        total: own.reduce((n, s) => n + length(s, now), 0),
        working: own.some((s) => !s.endedAt),
        forgotten: own.filter((s) => s.forgotten).length,
        days: weekDays(sunday).map((day) => {
          const list = own.filter((s) => dayOfShift(s) === day);
          return {
            day,
            ms: list.reduce((n, s) => n + length(s, now), 0),
            first: list[0]?.startedAt ?? null,
            last: list.at(-1)?.endedAt ?? null,
            forgotten: list.some((s) => s.forgotten),
            away: away.some((l) => l.userId === id && l.startsOn <= day && l.endsOn >= day),
          };
        }),
      };
    }),
    customers: timed,
  };
}
export type TeamWeek = Awaited<ReturnType<typeof teamWeek>>;

/** What one customer took so far, for whoever may hand them out. The caller has checked that. */
export async function spentOn(customerId: string) {
  return db
    .select({ id: users.id, name: users.name, ms: spent.mapWith(Number) })
    .from(worked)
    .innerJoin(users, eq(users.id, worked.userId))
    .where(eq(worked.customerId, customerId))
    .groupBy(users.id)
    .orderBy(desc(spent));
}
