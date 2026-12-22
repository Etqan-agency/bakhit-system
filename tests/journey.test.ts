import { describe, expect, test } from "vitest";
import { fileGaps, isExpired, journey, nextStep, type Situation } from "@/lib/journey";
import { days } from "@/lib/plural";

const now = new Date("2026-12-22T10:00:00Z");
const base: Situation = {
  stage: "sales",
  hasResponsible: true,
  deal: { column: "follow_up", lastContactAt: now, needsFollowUp: false },
  onboarding: null,
  tasks: { open: 0, late: 0 },
  issues: { open: 0, unclaimed: 0 },
  expired: false,
  startsOn: null,
  endsOn: null,
  renewal: "none",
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
  test("operations: the renewal, then what is late, then the specialist, then the rest", () => {
    const at = (over: Partial<Situation>) => say({ stage: "operations", ...over });
    const issues = { open: 2, unclaimed: 1 };
    expect(at({ expired: true, tasks: { open: 1, late: 1 } })).toContain("يتجدد");
    expect(at({ tasks: { open: 1, late: 1 }, issues })).toContain("متأخرة");
    expect(at({ tasks: { open: 1, late: 0 }, issues })).toContain("محتاجة أخصائي");
    expect(at({ tasks: { open: 1, late: 0 }, issues: { open: 2, unclaimed: 0 } })).toContain("مشكلتين");
    expect(at({ tasks: { open: 1, late: 0 } })).toContain("فاضل مهمة واحدة");
    expect(say({ stage: "one_time" })).toContain("اقفلها");
  });
  test("BR-09: a subscription covers its last day, and a renewal lifts the block", () => {
    const term = (endsOn: string | null, renewal = "none") => isExpired({ endsOn, renewal }, now);
    expect([term("2026-12-22"), term("2026-12-21"), term("2026-12-21", "renewed"), term(null)]).toEqual([
      false,
      true,
      false,
      false,
    ]);
  });
  test("subscriptions count calendar days", () => {
    const at = (endsOn: string, startsOn = "2026-07-01") => say({ stage: "subscription", startsOn, endsOn });
    expect(at("2026-12-20")).toContain("خلص من يومين");
    expect(at("2026-12-22")).toContain("النهارده");
    expect(at("2027-01-21")).toContain("فاضل 30 يوم");
    expect(at("2027-06-01")).toContain("شغال لحد");
    // A month that has just begun is not about to end.
    expect(at("2027-01-21", "2026-12-22")).toContain("شغال لحد");
    expect(at("2027-01-06", "2026-12-07")).toContain("فاضل 15 يوم");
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
