import { afterAll, expect, test } from "vitest";
import { RESPONSIBLE } from "@/lib/labels";
import { can } from "@/lib/policy";
import { db, pool } from "@/server/db";
import { customerOwners, customers, departments, users } from "@/server/db/schema";
import { customerScope, DEPARTMENT_OF_STAGE } from "@/server/domain/customers";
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
])("%s gets exactly the customers they may read", async (key) => {
  const actor = await actorFor(key);
  const [all, owners, people, depts, listed] = await Promise.all([
    db.select().from(customers),
    db.select().from(customerOwners),
    db.select().from(users),
    db.select().from(departments),
    db
      .select({ id: customers.id })
      .from(customers)
      .where(await customerScope(actor)),
  ]);
  const departmentOf = new Map(people.map((p) => [p.id, p.departmentId]));
  const allowed = all.filter((c) => {
    const ownerIds = owners.filter((o) => o.customerId === c.id).map((o) => o.userId);
    const stage = depts.find((d) => d.key === DEPARTMENT_OF_STAGE[c.stage])?.id;
    const departmentIds = [...ownerIds.map((id) => departmentOf.get(id)), stage].filter((id) => typeof id === "string");
    const needed = RESPONSIBLE[c.stage];
    const held = owners.some((o) => o.customerId === c.id && o.slot === needed);
    return can(actor, "customer.read", {
      ownerIds,
      departmentIds,
      vacant: held ? null : needed,
      caretakerIds: [],
    });
  });
  expect(listed.map((c) => c.id).sort()).toEqual(allowed.map((c) => c.id).sort());
  if (key === "gm") expect(listed).toHaveLength(all.length);
  if (key === "collections") expect(listed).toHaveLength(0);
  else expect(listed.length).toBeGreaterThan(0);
});
