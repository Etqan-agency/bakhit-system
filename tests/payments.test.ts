import { expect, test } from "vitest";
import { addMonths } from "@/lib/dates";
import { isDue } from "@/lib/journey";
import { paymentsProblem, splitPayments } from "@/lib/payments";

test("months never spill over", () => {
  expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
  expect(addMonths("2026-11-30", 3)).toBe("2027-02-28");
  expect(addMonths("2026-12-22", 12)).toBe("2027-12-22");
});
test("parts always add up, whole pounds first", () => {
  expect(splitPayments(1_000_000, 3, "2026-12-31").map((p) => [p.amount, p.dueOn])).toEqual([
    [333_300, "2026-12-31"],
    [333_300, "2027-01-31"],
    [333_400, "2027-02-28"],
  ]);
  for (const parts of [1, 2, 7, 24]) {
    const plan = splitPayments(1_234_567, parts, "2026-12-31");
    expect(paymentsProblem(1_234_567, "2026-12-31", plan)).toBeNull();
  }
});
test("a plan out of order or starting on another day is refused", () => {
  const [a, b] = splitPayments(1000_00, 2, "2026-12-01") as [never, never];
  expect(paymentsProblem(1000_00, "2026-12-01", [b, a])).toContain("أول دفعة");
  expect(paymentsProblem(1000_00, "2026-12-01", [a, a])).toContain("بالترتيب");
});
test("BR-14 on a card", () => {
  const now = new Date("2026-12-22T10:00:00Z");
  const talk = (day: string, column = "follow_up") => ({
    column,
    needsFollowUp: false,
    lastContactAt: new Date(`${day}T10:00:00Z`),
    createdAt: now,
  });
  expect([talk("2026-12-19"), talk("2026-12-18"), talk("2026-12-01", "lost")].map((d) => isDue(d, now))).toEqual([
    false,
    true,
    false,
  ]);
  expect(isDue({ ...talk("2026-12-22"), needsFollowUp: true }, now)).toBe(true);
});
