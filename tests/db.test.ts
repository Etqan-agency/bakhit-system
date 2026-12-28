import { eq, getTableColumns, notLike, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { normalizeArabic } from "@/lib/arabic";
import { addDays } from "@/lib/dates";
import type { Actor } from "@/lib/policy";
import { db, pool } from "@/server/db";
import { customers, events, invitations, subscriptions, userFunctions, users } from "@/server/db/schema";
import { acceptInvitation, approveApplicant, expireInvitations, rejectApplicant } from "@/server/domain/people";
import { renewalDates, subscriptionDates } from "@/server/domain/subscriptions";
import { actorFor } from "./actor";

afterAll(() => pool.end());

test("BR-20: the story is not emptied either", async () => {
  const before = await db.$count(events);
  const error = await db.execute(sql`truncate events`).catch((e) => String(e.cause ?? e));
  expect(error).toContain("append-only");
  expect(await db.$count(events)).toBe(before);
});

test("search text is folded the same way in SQL and in TypeScript", async () => {
  const names = (await db.select({ name: customers.name, search: customers.nameSearch }).from(customers)) as {
    name: string;
    search: string;
  }[];
  const tricky = ["  مَدرَسـة   أحمد ٠١٢ ", "ٱلإسراء", "مسؤول شئون", "ABC\tمقهى\n۴۵", "آية", "هُدىٰ"];
  for (const name of tricky) {
    const { rows } = await db.execute<{ search: string }>(sql`select ar_normalize(${name}) as search`);
    names.push({ name, search: rows[0]?.search as string });
  }
  expect(names.map((n) => n.search)).toEqual(names.map((n) => normalizeArabic(n.name)));
});

test("history can be added to but never changed", async () => {
  const [event] = await db.select().from(events).limit(1);
  const id = event?.id as string;
  await expect(db.update(events).set({ type: "x" }).where(eq(events.id, id))).rejects.toThrow();
  await expect(db.delete(events).where(eq(events.id, id))).rejects.toThrow();
  expect(await db.select().from(events).where(eq(events.id, id))).toEqual([event]);
});

test("a lost deal without a reason is refused by the database itself", async () => {
  await expect(db.execute(sql`update deals set lost_reason_id = null where "column" = 'lost'`)).rejects.toThrow();
});

test("the seeded subscriptions follow BR-06", async () => {
  // Other test files follow their own dates.
  const rows = await db
    .select(getTableColumns(subscriptions))
    .from(subscriptions)
    .innerJoin(customers, eq(customers.id, subscriptions.customerId))
    .where(notLike(customers.name, "%اختبار%"));
  expect(rows.length).toBeGreaterThan(10);
  for (const s of rows.filter((r) => r.startsOn)) {
    // A renewal goes on from the day after the term before it.
    const before = rows.find(
      (r) =>
        r.customerId === s.customerId && r.createdAt < s.createdAt && r.endsOn && s.startsOn === addDays(r.endsOn, 1),
    );
    expect(s.startsOn).toBe(
      before ? renewalDates(before.endsOn as string, s.paidOn, 1).startsOn : subscriptionDates(s.paidOn, 1).startsOn,
    );
    expect(s.lockedAt).not.toBeNull();
  }
  expect(await db.$count(subscriptions, sql`starts_on is null and paid_on < current_date - 15`)).toBe(0);
});

describe("joining the team", () => {
  let gm: Actor;
  let manager: Actor;
  let n = 0;
  beforeEach(async () => {
    gm = await actorFor("gm");
    manager = await actorFor("sales.manager");
  });
  const apply = async (domain: string, emailVerified = true) => {
    const [user] = await db
      .insert(users)
      .values({ name: "متقدم", email: `applicant${++n}@${domain}`, emailVerified })
      .returning();
    return user as typeof users.$inferSelect;
  };
  const statusOf = async (id: string) => (await db.query.users.findFirst({ where: eq(users.id, id) }))?.status;
  const seat = (who: Actor, userId: string) => ({
    userId,
    departmentId: who.departmentId as string,
    functions: ["sales" as const],
  });

  test("a manager approves a company address into their own department", async () => {
    const user = await apply("abdallah-bakhit.com");
    await approveApplicant(manager, seat(manager, user.id));
    expect(await statusOf(user.id)).toBe("active");
    expect(await db.select().from(userFunctions).where(eq(userFunctions.userId, user.id))).toHaveLength(1);
  });
  test("a manager cannot approve an outside address, nor fill another department", async () => {
    const outsider = await apply("example.com");
    await expect(approveApplicant(manager, seat(manager, outsider.id))).rejects.toThrow();
    const colleague = await apply("abdallah-bakhit.com");
    const other = await actorFor("operations.manager");
    await expect(approveApplicant(manager, seat(other, colleague.id))).rejects.toThrow();
    expect([await statusOf(outsider.id), await statusOf(colleague.id)]).toEqual(["pending", "pending"]);
  });
  test("look-alike domains are outside addresses", async () => {
    const user = await apply("abdallah-bakhit.com.example.com");
    await expect(approveApplicant(manager, seat(manager, user.id))).rejects.toThrow();
  });
  test("an unverified address waits, even for the general manager", async () => {
    const user = await apply("abdallah-bakhit.com", false);
    await expect(approveApplicant(gm, seat(manager, user.id))).rejects.toThrow();
  });
  test("of two decisions at the same moment only one counts", async () => {
    const user = await apply("abdallah-bakhit.com");
    const results = await Promise.allSettled([
      approveApplicant(manager, seat(manager, user.id)),
      rejectApplicant(gm, user.id),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  const invite = async (email: string, expiresAt: Date) => {
    await db.insert(invitations).values({
      email,
      name: "مدعو",
      departmentId: manager.departmentId as string,
      functions: ["sales"],
      invitedBy: manager.id,
      expiresAt,
    });
  };
  test("an invited address is let in once verified, and not before", async () => {
    const user = await apply("example.com", false);
    await invite(user.email, new Date(Date.now() + 60_000));
    await acceptInvitation(user.id);
    expect(await statusOf(user.id)).toBe("pending");
    await db.update(users).set({ emailVerified: true }).where(eq(users.id, user.id));
    await acceptInvitation(user.id);
    expect(await statusOf(user.id)).toBe("active");
  });
  test("an expired invitation lets nobody in", async () => {
    const user = await apply("example.com");
    await invite(user.email, new Date(Date.now() - 60_000));
    await acceptInvitation(user.id);
    expect(await statusOf(user.id)).toBe("pending");
    expect(await expireInvitations()).toBe(1);
  });
});
