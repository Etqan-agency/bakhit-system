import { describe, expect, test } from "vitest";
import { normalizeArabic } from "@/lib/arabic";
import { cairoDay, greeting } from "@/lib/dates";
import { formatPounds, parsePounds } from "@/lib/money";
import { displayPhone, toE164 } from "@/lib/phone";
import { subscriptionDates } from "@/server/domain/subscriptions";
import { panelPath, railGeometry, railPath } from "@/ui/shell/geometry";

test("spelling variants of the same Arabic word fold together", () => {
  expect(normalizeArabic("أحمد")).toBe(normalizeArabic("احمد"));
  expect(normalizeArabic("مَدرَسـة")).toBe(normalizeArabic("مدرسه"));
  expect(normalizeArabic("  Pin   ٠١٢ ")).toBe("pin 012");
});

describe("phone", () => {
  test.each([
    ["01001234567", "+201001234567"],
    ["٠١٠٠ ١٢٣ ٤٥٦٧", "+201001234567"],
    ["+20 100 123 4567", "+201001234567"],
    ["00201001234567", "+201001234567"],
    ["201001234567", "+201001234567"],
    ["0227941234", "+20227941234"],
    ["+966501234567", "+966501234567"],
  ])("%s", (input, expected) => expect(toE164(input)).toBe(expected));
  test.each(["", "0100123", "01301234567", "1001234567", "+20123"])("rejects %j", (input) =>
    expect(toE164(input)).toBeNull(),
  );
  test("reads naturally on screen", () => expect(displayPhone("+201001234567")).toBe("010 0123 4567"));
});

describe("money", () => {
  test.each([
    ["1,250.50", 125050],
    ["١٢٥٠٫٥", 125050],
    ["0.07", 7],
    ["1٬000", 100000],
  ])("%s", (input, expected) => expect(parsePounds(input)).toBe(expected));
  test.each(["", "-5", "1.234", "abc", "99999999999999999"])("rejects %j", (input) =>
    expect(parsePounds(input)).toBeNull(),
  );
  test("formats without inventing decimals", () => {
    expect(formatPounds(125050)).toBe("1,250.50");
    expect(formatPounds(3840000)).toBe("38,400");
  });
});

test("the calendar day is Cairo's, not the server's", () => {
  expect(cairoDay(new Date("2026-01-15T22:30:00Z"))).toBe("2026-01-16");
  expect(cairoDay(new Date("2026-07-15T21:30:00Z"))).toBe("2026-07-16"); // summer time
  expect(greeting(new Date("2026-01-15T07:00:00Z"))).toBe("صباح الخير");
  expect(greeting(new Date("2026-01-15T22:30:00Z"))).toBe("مساء الخير");
});

describe("BR-06: a subscription starts 14 days after payment", () => {
  test.each([
    ["2026-01-01", 1, "2026-01-15", "2026-02-14"],
    ["2026-01-17", 1, "2026-01-31", "2026-02-27"],
    ["2026-12-20", 12, "2027-01-03", "2028-01-02"],
    ["2028-02-15", 12, "2028-02-29", "2029-02-27"],
  ])("paid %s for %i months", (paidOn, months, startsOn, endsOn) =>
    expect(subscriptionDates(paidOn, months)).toEqual({ startsOn, endsOn }),
  );
});

describe("shell shapes", () => {
  const screens = [
    { w: 1440, h: 900, phone: false },
    { w: 1024, h: 600, phone: false },
    { w: 360, h: 740, phone: true },
  ];
  test.each(screens)("every button fits on the rail at $w x $h", (view) => {
    for (let sections = 1; sections <= 6; sections++) {
      const rail = railGeometry(view, sections);
      expect(rail.centers).toHaveLength(sections + 1);
      for (const c of rail.centers) {
        expect(c).toBeGreaterThan(20);
        expect(c).toBeLessThan(rail.length - 20);
        expect(railPath(rail, c, 1)).not.toContain("NaN");
      }
    }
  });
  test("the panel has no shape until it is measured", () => {
    expect(panelPath({ w: 0, h: 0, tab: 190, drop: 58, center: 100, dent: 15 })).toBe("");
    expect(panelPath({ w: 1200, h: 800, tab: 190, drop: 58, center: 100, dent: 15 })).toMatch(/^M.*Z$/);
  });
});
