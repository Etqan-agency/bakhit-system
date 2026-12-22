import { describe, expect, test } from "vitest";
import { visibleNav } from "@/lib/nav";
import { type Actor, can } from "@/lib/policy";

const actor = (over: Partial<Actor>): Actor => ({
  id: "me",
  name: "",
  email: "",
  status: "active",
  level: "employee",
  departmentId: "sales",
  functions: [],
  ...over,
});
const gm = actor({ level: "gm", departmentId: null });
const manager = actor({ level: "dept_manager" });
const viewer = actor({ level: "dept_viewer" });
const seller = actor({ functions: ["sales"] });

test("nobody can do anything before approval or after being disabled", () => {
  expect(can({ ...gm, status: "pending" }, "settings.manage")).toBe(false);
  expect(can({ ...gm, status: "disabled" }, "settings.manage")).toBe(false);
});

describe("approving applicants", () => {
  const company = { isCompanyEmail: true, emailVerified: true };
  test("company address: a department manager is enough", () => {
    expect(can(manager, "user.approve", company)).toBe(true);
    expect(can(seller, "user.approve", company)).toBe(false);
    expect(can(viewer, "user.approve", company)).toBe(false);
  });
  test("any other address needs the general manager", () => {
    expect(can(manager, "user.approve", { ...company, isCompanyEmail: false })).toBe(false);
    expect(can(gm, "user.approve", { ...company, isCompanyEmail: false })).toBe(true);
  });
  test("an unverified address is never approved", () =>
    expect(can(gm, "user.approve", { ...company, emailVerified: false })).toBe(false));
});

describe("customers", () => {
  const mine = { ownerIds: ["me"], departmentIds: ["other"] };
  const department = { ownerIds: ["x"], departmentIds: ["sales"] };
  const foreign = { ownerIds: ["x"], departmentIds: ["other"] };
  test.each([
    ["gm", gm, true, true, true],
    ["manager", manager, true, true, false],
    ["viewer", viewer, true, true, false],
    ["employee", seller, true, false, false],
  ] as const)("%s reads", (_, who, own, dept, other) => {
    expect([mine, department, foreign].map((c) => can(who, "customer.read", c))).toEqual([own, dept, other]);
  });
  test("a viewer looks but does not touch", () => {
    expect(can(viewer, "customer.update", department)).toBe(false);
    expect(can(viewer, "customer.assign", department)).toBe(false);
    expect(can(manager, "customer.assign", department)).toBe(true);
  });
  test("owning a customer is not the right to hand it over", () =>
    expect(can(seller, "customer.assign", mine)).toBe(false));
});

test("nobody manages their own account", () => {
  expect(can(gm, "user.manage", { id: "me", departmentId: null })).toBe(false);
  expect(can(manager, "user.manage", { id: "x", departmentId: "sales" })).toBe(true);
  expect(can(manager, "user.manage", { id: "x", departmentId: "other" })).toBe(false);
});

test("the menu shows each person only their own work", () => {
  const pages = (a: Actor) => visibleNav(a).flatMap((s) => s.pages.map((p) => p.href));
  expect(pages(seller)).toContain("/pipeline/sales");
  expect(pages(seller)).not.toContain("/pipeline/operations");
  expect(pages(seller)).not.toContain("/team/members");
  expect(pages(manager)).toContain("/team/members");
  expect(pages(manager)).not.toContain("/design");
  expect(pages(gm)).toContain("/design");
});
