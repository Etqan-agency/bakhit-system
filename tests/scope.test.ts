import { afterAll, expect, test } from "vitest";
import { NEEDS, type Slot } from "@/lib/labels";
import { can } from "@/lib/policy";
import { db, pool } from "@/server/db";
import { customerOwners, customers, departments, issues, users } from "@/server/db/schema";
import { customerScope, DEPARTMENTS_OF_STAGE } from "@/server/domain/customers";
import { actorFor } from "./actor";

afterAll(() => pool.end());

/** The list query and the permission rule are two implementations of one rule. */
test.each([
  "gm",
  "sales.manager",
  "sales",
  "sales2",
  "viewer",
  "relationship.manager",
  "onboarding",
  "accounts",
  "collections",
  "operations.manager",
  "operations",
  "technical",
  // while a colleague is on leave
  "sales for sales2",
  "operations for technical",
  "collections for accounts",
])("%s gets exactly the customers they may read", async (who) => {
  const [key = "", colleague] = who.split(" for ");
  const covers = colleague ? [(await actorFor(colleague)).id] : [];
  const actor = { ...(await actorFor(key)), covers };
  const [all, owners, people, depts, troubles, listed] = await Promise.all([
    db.select().from(customers),
    db.select().from(customerOwners),
    db.select().from(users),
    db.select().from(departments),
    db.select().from(issues),
    db
      .select({ id: customers.id })
      .from(customers)
      .where(await customerScope(actor)),
  ]);
  const departmentOf = new Map(people.map((p) => [p.id, p.departmentId]));
  const allowed = all.filter((c) => {
    const held = owners.filter((o) => o.customerId === c.id).map((o) => ({ id: o.userId, slot: o.slot }));
    const working = depts.filter((d) => DEPARTMENTS_OF_STAGE[c.stage].includes(d.key)).map((d) => d.id);
    const broken = troubles.some((i) => i.customerId === c.id && i.status !== "solved");
    const needed: Slot[] = [...NEEDS[c.stage], ...(broken ? (["technical"] as const) : [])];
    return can(actor, "customer.read", {
      owners: held,
      departmentIds: [...held.map((o) => departmentOf.get(o.id)), ...working].filter((id) => typeof id === "string"),
      vacant: needed.filter((slot) => !held.some((o) => o.slot === slot)),
    });
  });
  expect(listed.map((c) => c.id).sort()).toEqual(allowed.map((c) => c.id).sort());
  if (key === "gm") expect(listed).toHaveLength(all.length);
  if (who === "collections") expect(listed).toHaveLength(0);
  else expect(listed.length).toBeGreaterThan(0);
});
