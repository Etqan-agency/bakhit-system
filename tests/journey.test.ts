import { describe, expect, test } from "vitest";
import { fileGaps, journey, nextStep, type Situation } from "@/lib/journey";
import { days } from "@/lib/plural";

const now = new Date("2026-12-22T10:00:00Z");
const base: Situation = {
  stage: "sales",
  hasResponsible: true,
  deal: { column: "follow_up", lastContactAt: now, needsFollowUp: false },
  onboarding: null,
  tasks: { open: 0, late: 0 },
  endsOn: null,
};
const say = (over: Partial<Situation>) => nextStep({ ...base, ...over }, now);

test("Arabic counts", () => {
  expect([1, 2, 3, 10, 11, 100, 103].map(days)).toEqual([
    "يوم",
    "يومين",
    "3 أيام",
    "10 أيام",
    "11 يوم",
    "100 يوم",
    "103 أيام",
  ]);
});

describe("the next step", () => {
  const spoke = (iso: string) => ({ column: "follow_up" as const, lastContactAt: new Date(iso), needsFollowUp: false });
  test("BR-14: three quiet days are fine, the fourth is not", () => {
    expect(say({ deal: spoke("2026-12-19T08:00:00Z") })).toContain("كمّل");
    expect(say({ deal: spoke("2026-12-18T20:00:00Z") })).toBe("محدش كلّمه من 4 أيام. اتصل بيه.");
  });
  test("nobody responsible comes first", () => {
    expect(say({ hasResponsible: false })).toContain("مندوب");
    expect(say({ stage: "operations", hasResponsible: false, tasks: { open: 3, late: 3 } })).toContain("مسؤول تشغيل");
  });
  test("subscriptions count calendar days", () => {
    const at = (endsOn: string) => say({ stage: "subscription", endsOn });
    expect(at("2026-12-20")).toContain("خلص من يومين");
    expect(at("2026-12-22")).toContain("النهارده");
    expect(at("2027-01-21")).toContain("فاضل 30 يوم");
    expect(at("2027-06-01")).toContain("شغال لحد");
  });
});

test("steps end where the customer's road ends", () => {
  expect(journey("one_time")).toEqual({ steps: ["المبيعات", "التجهيز", "التشغيل", "تم"], at: 2 });
  expect(journey("done").at).toBe(4);
});

test("a receipt is only missed once the deal is won", () => {
  const file = { phone: true, services: 1, branches: 1, won: false, receipt: false };
  expect(fileGaps(file)).toEqual([]);
  expect(fileGaps({ ...file, won: true }).map((g) => g.key)).toEqual(["receipt"]);
});
