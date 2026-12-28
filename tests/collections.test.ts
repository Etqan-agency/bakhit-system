import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { addDays, cairoDay } from "@/lib/dates";
import type { Slot } from "@/lib/labels";
import { type Actor, can } from "@/lib/policy";
import { db, pool } from "@/server/db";
import { customerOwners, customers, deals, events, instalments, users } from "@/server/db/schema";
import {
  confirmPayment,
  outstanding,
  type PaymentRow,
  paymentsOf,
  received,
  remindPayment,
  revertPayment,
  summarise,
} from "@/server/domain/collections";
import { canRead } from "@/server/domain/customer-file";
import { actorFor } from "./actor";

afterAll(() => pool.end());
const today = cairoDay();

/** The payment list and the permission rule are two implementations of one rule. */
test.each([
  "gm",
  "sales.manager",
  "sales",
  "viewer",
  "relationship.manager",
  "onboarding",
  "accounts",
  "collections",
  "operations.manager",
  "operations",
])("%s gets exactly the payments they may see", async (key) => {
  const actor = await actorFor(key);
  const [owed, owners, people, listed] = await Promise.all([
    db
      .select({ id: instalments.id, customerId: deals.customerId, receivedAt: instalments.receivedAt })
      .from(instalments)
      .innerJoin(deals, eq(deals.id, instalments.dealId)),
    db.select().from(customerOwners),
    db.select().from(users),
    outstanding(actor),
  ]);
  const departmentOf = new Map(people.map((p) => [p.id, p.departmentId]));
  const allowed = owed.filter((p) => {
    const held = owners
      .filter((o) => o.customerId === p.customerId)
      .map((o) => ({ id: o.userId, slot: o.slot, departmentId: departmentOf.get(o.userId) }));
    return !p.receivedAt && can(actor, "payments.read", { owners: held, departmentIds: [], vacant: [] });
  });
  expect(listed.map((p) => p.id).sort()).toEqual(allowed.map((p) => p.id).sort());
  if (["gm", "collections"].includes(key)) expect(listed).toHaveLength(owed.filter((p) => !p.receivedAt).length);
});

describe("a payment", () => {
  let gm: Actor;
  let collector: Actor;
  let accounts: Actor;
  let seller: Actor;
  let operator: Actor;
  let manager: Actor;
  beforeAll(async () => {
    [gm, collector, accounts, seller, operator, manager] = (await Promise.all(
      ["gm", "collections", "accounts", "sales", "operations", "relationship.manager"].map(actorFor),
    )) as [Actor, Actor, Actor, Actor, Actor, Actor];
  });
  async function add(dueOn: string[], owners: Partial<Record<Slot, Actor>> = { account_manager: accounts }) {
    const [customer] = await db.insert(customers).values({ name: "تحصيل اختبار", stage: "subscription" }).returning();
    const customerId = customer?.id as string;
    await db
      .insert(customerOwners)
      .values(Object.entries(owners).map(([slot, a]) => ({ customerId, slot: slot as Slot, userId: a.id })));
    const [deal] = await db
      .insert(deals)
      .values({ customerId, column: "won", value: 100_000 * dueOn.length })
      .returning();
    const dealId = deal?.id as string;
    const rows = await db
      .insert(instalments)
      .values(dueOn.map((day, i) => ({ dealId, seq: i + 1, amount: 100_000, dueOn: day })))
      .returning();
    return { customerId, refs: rows.map((r) => ({ customerId, id: r.id })) as [Ref, ...Ref[]] };
  }
  type Ref = { customerId: string; id: string };
  const typesOf = async (id: string) =>
    (await db.select().from(events).where(eq(events.customerId, id)).orderBy(events.at)).map((e) => e.type);

  test("collections confirms without ever opening the file, once, and can take it back", async () => {
    const { customerId, refs } = await add([addDays(today, -5), addDays(today, 20)]);
    const [first] = refs;
    const got = { ...first, receivedOn: addDays(today, -1), method: "إنستاباي" };
    expect(await canRead(collector, customerId)).toBe(false);
    expect((await outstanding(collector)).find((p) => p.id === first.id)).toMatchObject({
      readable: false,
      seq: 1,
      parts: 2,
      dealValue: 200_000,
      follower: accounts.name,
      may: { remind: true, confirm: true },
    });
    await expect(confirmPayment(collector, { ...got, receivedOn: addDays(today, 1) })).rejects.toThrow("لسه ما جاش");
    const tries = await Promise.allSettled([confirmPayment(collector, got), confirmPayment(gm, got)]);
    expect(tries.map((t) => t.status).sort()).toEqual(["fulfilled", "rejected"]);
    const row = (await received(collector, "quarter")).find((p) => p.id === first.id);
    expect(row && cairoDay(row.receivedAt as Date)).toBe(addDays(today, -1));
    expect(row?.method).toBe("إنستاباي");
    await expect(remindPayment(accounts, first)).rejects.toThrow("وصلت");
    await revertPayment(collector, first);
    expect((await outstanding(collector)).some((p) => p.id === first.id)).toBe(true);
    expect(await typesOf(customerId)).toEqual(["payment.confirmed", "payment.reverted"]);
  });
  test("whoever follows the customer reminds, their manager may confirm, nobody else touches it", async () => {
    const { customerId, refs } = await add([today]);
    const [one] = refs;
    const got = { ...one, receivedOn: today, method: "كاش" };
    await expect(confirmPayment(accounts, got)).rejects.toThrow("صلاحياتك");
    await expect(confirmPayment(seller, got)).rejects.toThrow("مش موجود");
    await expect(remindPayment(operator, one)).rejects.toThrow("صلاحياتك");
    expect(await paymentsOf(operator, customerId)).toEqual([]);
    await remindPayment(accounts, one);
    await expect(remindPayment(collector, one)).rejects.toThrow("اتفكّر النهارده");
    expect((await paymentsOf(accounts, customerId))[0]).toMatchObject({ remindedBy: accounts.name });
    await confirmPayment(manager, got);
  });
  test("a manager does not declare the money of a customer they follow themselves", async () => {
    const { customerId, refs } = await add([today, addDays(today, 30)], { account_manager: manager });
    const [one, two] = refs as [Ref, Ref];
    const got = { ...one, receivedOn: today, method: "كاش" };
    expect((await paymentsOf(manager, customerId)).map((p) => p.may)).toEqual(
      Array(2).fill({ remind: true, confirm: false }),
    );
    await expect(confirmPayment(manager, got)).rejects.toThrow("صلاحياتك");
    await confirmPayment(collector, got);
    await expect(revertPayment(manager, one)).rejects.toThrow("صلاحياتك");
    await confirmPayment(gm, { ...two, receivedOn: today, method: "كاش" });
    // Somebody else's customer in their department is still theirs to confirm.
    const { customerId: other } = await add([today]);
    expect((await paymentsOf(manager, other))[0]?.may.confirm).toBe(true);
    // Doing the work of whoever follows the customer is following the customer.
    const standing = { ...manager, covers: [accounts.id] };
    expect((await paymentsOf(standing, other))[0]?.may.confirm).toBe(false);
  });
  test("a payment is only reached through its own customer", async () => {
    const [mine, other] = [await add([today]), await add([today], { sales: seller })];
    const mixed = { customerId: mine.customerId, id: other.refs[0].id };
    await expect(remindPayment(accounts, mixed)).rejects.toThrow("مش موجودة");
  });
});

test("the figures: late, the next 30 days, and eight weeks without what is late", () => {
  const row = (dueOn: string, amount = 100) => ({ dueOn, amount }) as PaymentRow;
  const day = "2026-12-22";
  const sums = summarise(
    [row("2026-12-21"), row("2026-12-22"), row("2026-12-28"), row("2026-12-29"), row("2027-01-21"), row("2027-01-22")],
    day,
  );
  expect(sums.all).toEqual({ count: 6, amount: 600 });
  expect(sums.late).toEqual({ count: 1, amount: 100 });
  expect(sums.month).toEqual({ count: 4, amount: 400 });
  expect(sums.weeks.map((w) => w.amount)).toEqual([200, 100, 0, 0, 200, 0, 0, 0]);
  expect(sums.weeks[1]?.from).toBe("2026-12-29");
});
