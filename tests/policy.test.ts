import { describe, expect, test } from "vitest";
import type { Slot } from "@/lib/labels";
import { visibleNav } from "@/lib/nav";
import { type Actor, type CustomerRef, can } from "@/lib/policy";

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
  const held = (id: string, slot: Slot, departmentId: string): CustomerRef => ({
    owners: [{ id, slot }],
    departmentIds: [departmentId],
    vacant: [],
  });
  const mine = held("me", "sales", "other");
  const department = held("x", "sales", "sales");
  const foreign = held("x", "sales", "other");
  test.each([
    ["gm", gm, true, true, true],
    ["manager", manager, true, true, false],
    ["viewer", viewer, true, true, false],
    ["employee", seller, true, false, false],
  ] as const)("%s reads", (_, who, own, dept, other) => {
    expect([mine, department, foreign].map((c) => can(who, "customer.read", c))).toEqual([own, dept, other]);
  });
  test("BR-05: whoever could claim a free customer sees it, but cannot change it yet", () => {
    const clerk = actor({ functions: ["onboarding"] });
    const free = { ...foreign, vacant: ["onboarding" as const] };
    expect(can(clerk, "customer.read", free)).toBe(true);
    expect(can(clerk, "customer.update", free)).toBe(false);
    expect(can(seller, "customer.read", free)).toBe(false);
    expect(can(seller, "customer.read", { ...foreign, vacant: ["sales"] })).toBe(false);
  });
  test("only caretakers and managers ask the customer for something", () => {
    expect(can(seller, "onboarding.manage", mine)).toBe(false);
    expect(can(seller, "onboarding.manage", held("me", "account_manager", "other"))).toBe(true);
    expect(can(manager, "onboarding.manage", department)).toBe(true);
    expect(can(viewer, "onboarding.manage", department)).toBe(false);
  });
  test("operations does the work, the account manager may ask for it, the seller neither", () => {
    const may = (slot: Slot) =>
      (["operations.request", "operations.work", "issue.work"] as const).map((action) =>
        can(seller, action, held("me", slot, "other")),
      );
    expect(may("sales")).toEqual([false, false, false]);
    expect(may("account_manager")).toEqual([true, false, false]);
    expect(may("operations")).toEqual([true, true, false]);
    expect(may("technical")).toEqual([true, false, true]);
    expect(can(manager, "operations.work", department)).toBe(true);
    expect(can(viewer, "operations.work", department)).toBe(false);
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
  expect(can(gm, "user.manage", { id: "me", departmentId: null, level: "gm" })).toBe(false);
  expect(can(manager, "user.manage", { id: "x", departmentId: "sales", level: "employee" })).toBe(true);
  expect(can(manager, "user.manage", { id: "x", departmentId: "other", level: "employee" })).toBe(false);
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
