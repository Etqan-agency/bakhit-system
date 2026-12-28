import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { addDays, cairoDay } from "@/lib/dates";
import { type Actor, can } from "@/lib/policy";
import { type Db, db } from "../db";
import { leaves, notifications, users } from "../db/schema";
import { assertCan, DomainError } from "../errors";
import { recordEvent } from "../events/record";
import { notify } from "./notices";

const on = (day: string) => and(lte(leaves.startsOn, day), gte(leaves.endsOn, day)) as SQL;

/** Who stands in for whom today. The substitute sees and does what the colleague could with their customers. */
export const standInsToday = (conn: Db = db, today = cairoDay()) =>
  conn
    .select({ userId: leaves.userId, substituteId: leaves.substituteId, endsOn: leaves.endsOn, name: users.name })
    .from(leaves)
    .innerJoin(users, eq(users.id, leaves.userId))
    .where(and(on(today), isNotNull(leaves.substituteId)));

/** Somebody, and whoever does their work today */
export async function withStandIn(conn: Db, userId: string, today = cairoDay()) {
  const [away] = (await standInsToday(conn, today)).filter((s) => s.userId === userId);
  return [userId, away?.substituteId].filter((id) => typeof id === "string");
}

/** Everyone on leave today (BR-18) */
export const awayToday = (conn: Db = db, today = cairoDay()) =>
  conn.select({ userId: leaves.userId, endsOn: leaves.endsOn }).from(leaves).where(on(today));

const substitute = alias(users, "substitute");
const PAST_DAYS = 90;
/** The leaves of the people this manager answers for: now and coming first, then the latest ones that are over. */
export async function listLeaves(actor: Actor) {
  assertCan(actor, "team.read");
  const today = cairoDay();
  const rows = await db
    .select({
      id: leaves.id,
      startsOn: leaves.startsOn,
      endsOn: leaves.endsOn,
      note: leaves.note,
      person: { id: users.id, name: users.name, departmentId: users.departmentId, level: users.level },
      substitute: substitute.name,
    })
    .from(leaves)
    .innerJoin(users, eq(users.id, leaves.userId))
    .leftJoin(substitute, eq(substitute.id, leaves.substituteId))
    .where(
      and(
        gte(leaves.endsOn, addDays(today, -PAST_DAYS)),
        actor.level === "gm" ? undefined : eq(users.departmentId, actor.departmentId ?? actor.id),
      ),
    )
    .orderBy(sql`${leaves.endsOn} < ${today}`, asc(leaves.startsOn));
  return rows.map((r) => ({
    ...r,
    when: r.endsOn < today ? ("past" as const) : r.startsOn <= today ? ("now" as const) : ("next" as const),
    editable: can(actor, "leave.manage", r.person) && r.endsOn >= today,
  }));
}
export type LeaveRow = Awaited<ReturnType<typeof listLeaves>>[number];

export type NewLeave = {
  userId: string;
  startsOn: string;
  endsOn: string;
  substituteId: string | null;
  note: string | null;
};
export async function addLeave(actor: Actor, input: NewLeave) {
  const { userId, startsOn, endsOn, substituteId, note } = input;
  if (endsOn < startsOn) throw new DomainError("آخر يوم لازم يبقى بعد أول يوم.");
  if (endsOn < cairoDay()) throw new DomainError("الإجازة دي خلصت خلاص. اختار أيام جاية.");
  if (substituteId === userId) throw new DomainError("البديل لازم يبقى حد تاني.");
  await db.transaction(async (tx) => {
    // Locked, so the same leave entered twice at once is refused the second time.
    const [person] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (person?.status !== "active") throw new DomainError("الموظف ده مش مفعّل.");
    assertCan(actor, "leave.manage", person);
    const overlaps = (id: string) =>
      tx.$count(leaves, and(eq(leaves.userId, id), lte(leaves.startsOn, endsOn), gte(leaves.endsOn, startsOn)));
    if (await overlaps(userId)) throw new DomainError(`${person.name} عنده إجازة متسجّلة في الأيام دي.`);
    const [cover] = substituteId ? await tx.select().from(users).where(eq(users.id, substituteId)) : [];
    if (substituteId) {
      if (cover?.status !== "active") throw new DomainError("البديل مش مفعّل.");
      // BR-10: work that changes hands stays inside the department.
      if (cover.departmentId !== person.departmentId) throw new DomainError("البديل لازم يبقى من نفس القسم.");
      if (await overlaps(substituteId)) throw new DomainError(`${cover.name} هو كمان في إجازة وقتها.`);
    }
    // With or without a substitute of their own: the colleague they stand in for would be left with nobody.
    const covering = await tx.$count(
      leaves,
      and(eq(leaves.substituteId, userId), lte(leaves.startsOn, endsOn), gte(leaves.endsOn, startsOn)),
    );
    if (covering) throw new DomainError(`${person.name} نفسه بديل لزميل في الأيام دي. غيّر بديل زميله الأول.`);
    await tx.insert(leaves).values({ userId, startsOn, endsOn, substituteId, note });
    const span = { startsOn, endsOn };
    const by = actor.name;
    const sub = cover?.name ?? null;
    await recordEvent(tx, {
      type: "leave.added",
      actorId: actor.id,
      data: { userId, name: person.name, ...span, substitute: sub },
    });
    await notify(tx, actor, [userId], {
      type: "leave.added",
      customerId: null,
      data: { by, ...span, substitute: sub },
    });
    await notify(tx, actor, [substituteId], {
      type: "leave.cover",
      customerId: null,
      data: { name: person.name, ...span },
      important: true,
    });
  });
}

/** One that has begun ends yesterday, so the days that were taken stay in the record. */
export async function cancelLeave(actor: Actor, id: string) {
  const today = cairoDay();
  await db.transaction(async (tx) => {
    const [found] = await tx
      .select({ leave: leaves, person: users })
      .from(leaves)
      .innerJoin(users, eq(users.id, leaves.userId))
      .where(eq(leaves.id, id))
      .for("update");
    if (!found) return;
    const { leave, person } = found;
    assertCan(actor, "leave.manage", person);
    if (leave.endsOn < today) throw new DomainError("الإجازة دي خلصت خلاص.");
    if (leave.startsOn < today) {
      await tx
        .update(leaves)
        .set({ endsOn: addDays(today, -1) })
        .where(eq(leaves.id, id));
    } else {
      await tx.delete(leaves).where(eq(leaves.id, id));
    }
    const { startsOn, endsOn, substituteId } = leave;
    const span = { startsOn, endsOn };
    const data = { userId: person.id, name: person.name, ...span };
    await recordEvent(tx, { type: "leave.removed", actorId: actor.id, data });
    // What they were told before is not true any more.
    const told = substituteId ? [person.id, substituteId] : [person.id];
    await tx
      .update(notifications)
      .set({ readAt: new Date() })
      .where(
        and(
          inArray(notifications.userId, told),
          inArray(notifications.type, ["leave.added", "leave.cover"]),
          isNull(notifications.readAt),
          sql`${notifications.data} @> ${JSON.stringify(span)}::jsonb`,
        ),
      );
    const early = startsOn < today;
    await notify(tx, actor, [person.id], {
      type: "leave.removed",
      customerId: null,
      data: { by: actor.name, ...span, early },
    });
    await notify(tx, actor, [substituteId], {
      type: "leave.uncovered",
      customerId: null,
      data: { name: person.name, ...span, early },
      important: true,
    });
  });
}
