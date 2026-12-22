import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { addDays, addMonths, cairoDay, monthOf } from "@/lib/dates";
import type { Actor } from "@/lib/policy";
import { askedSpan, formatWait, growth, lastMonths, SPANS, type Span, type SpanKey, share, spanOf } from "@/lib/span";
import { db, pool } from "@/server/db";
import { received } from "@/server/domain/collections";
import { companyFigures, companyMonths } from "@/server/domain/company";
import { actorFor } from "./actor";

let gm: Actor;
beforeAll(async () => {
  gm = await actorFor("gm");
});
afterAll(() => pool.end());
const today = cairoDay();
const inside = (at: Date | null, { from, to }: Span) => at !== null && cairoDay(at) >= from && cairoDay(at) <= to;
const total = (list: { value: number | null }[]) => list.reduce((n, d) => n + (d.value ?? 0), 0);
const median = (list: number[]) => {
  const sorted = [...list].sort((a, b) => a - b);
  const half = sorted.length / 2;
  return sorted.length % 2
    ? (sorted[Math.floor(half)] as number)
    : ((sorted[half - 1] as number) + (sorted[half] as number)) / 2;
};

describe("the stretch and the one before", () => {
  test("a month still running is compared with the same days of the one before", () => {
    expect(spanOf("month", "2026-12-22")).toEqual({
      from: "2026-12-01",
      to: "2026-12-22",
      before: { from: "2026-11-01", to: "2026-11-22" },
    });
    expect(spanOf("month", "2026-03-31").before).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(spanOf("month", "2027-01-01").before).toEqual({ from: "2026-12-01", to: "2026-12-01" });
  });
  test("whole months, quarters and years", () => {
    expect(spanOf("last", "2026-12-22")).toEqual({
      from: "2026-11-01",
      to: "2026-11-30",
      before: { from: "2026-10-01", to: "2026-10-31" },
    });
    expect(spanOf("quarter", "2026-12-22").before).toEqual({ from: "2026-07-01", to: "2026-09-22" });
    expect(spanOf("year", "2026-12-22")).toMatchObject({ from: "2026-01-01", before: { from: "2025-01-01" } });
    expect(lastMonths("2026-03-10")).toHaveLength(12);
    expect(lastMonths("2026-03-10")[0]).toBe("2025-04-01");
  });
  test("the two never overlap, on any day of a year", () => {
    for (let d = "2026-01-01"; d < "2027-01-02"; d = addDays(d, 1)) {
      for (const key of Object.keys(SPANS) as SpanKey[]) {
        const { from, to, before } = spanOf(key, d);
        expect(before.from <= before.to && before.to < from && from <= to, `${key} ${d}`).toBe(true);
      }
    }
  });
  test("small sums", () => {
    expect(askedSpan("toString")).toBe("month");
    expect(askedSpan("year")).toBe("year");
    expect([growth(150, 100), growth(50, 100), growth(5, 0)]).toEqual([50, -50, null]);
    expect([share(1, 3), share(0, 0)]).toEqual([33, null]);
    expect([600_000, 7_200_000, 3 * 86_400_000].map(formatWait)).toEqual(["أقل من ساعة", "ساعتين", "3 أيام"]);
  });
});

/** Everything counted a second time, by hand, from the rows themselves */
describe("the figures", () => {
  const all = async () => {
    const [deals, terms, plans, parts, onboardings, issues, activities] = await Promise.all([
      db.query.deals.findMany(),
      db.query.subscriptions.findMany(),
      db.query.plans.findMany(),
      db.query.instalments.findMany(),
      db.query.onboardings.findMany(),
      db.query.issues.findMany(),
      db.query.activities.findMany(),
    ]);
    const months = (id: string) => plans.find((p) => p.id === id)?.months ?? null;
    const recurring = (day: string) => {
      const live = terms.filter((t) => t.startsOn && t.endsOn && t.startsOn <= day && t.endsOn >= day);
      expect(new Set(live.map((t) => t.customerId)).size).toBe(live.length);
      return Math.round(live.reduce((n, t) => n + t.value / (months(t.planId) ?? Number.POSITIVE_INFINITY), 0));
    };
    return { deals, terms, parts, onboardings, issues, activities, recurring };
  };

  test.each(Object.keys(SPANS) as SpanKey[])("%s", async (key) => {
    const span = spanOf(key);
    const [f, rows] = await Promise.all([companyFigures(gm, span), all()]);
    const fresh = rows.deals.filter((d) => !d.isRenewal);
    for (const [side, when] of [
      ["now", span],
      ["before", span.before],
    ] as const) {
      expect(f.recurring[side].amount).toBe(rows.recurring(when.to));
      const paid = rows.parts.filter((p) => inside(p.receivedAt, when));
      expect(f.money[side]).toEqual({ amount: paid.reduce((n, p) => n + p.amount, 0), count: paid.length });
      const closed = fresh.filter((d) => inside(d.closedAt, when));
      const won = closed.filter((d) => d.column === "won");
      expect(f.sales[side]).toMatchObject({ won: won.length, value: total(won) });
      expect(f.sales[side].lost).toBe(closed.filter((d) => d.column === "lost").length);
      const over = rows.terms.filter(
        (t) => t.endsOn && t.endsOn >= when.from && t.endsOn <= when.to && t.endsOn < today,
      );
      const renewed = over.filter((t) => t.renewal === "renewed").length;
      expect(f.renewals[side]).toEqual({ ended: over.length, renewed, rate: share(renewed, over.length) });
      if (side === "now") expect(f.gone).toHaveLength(over.length - renewed);
    }

    const came = fresh.filter((d) => inside(d.createdAt, span));
    const { funnel } = f;
    const won = came.filter((d) => d.column === "won");
    const ready = won.filter((d) => rows.onboardings.some((o) => o.customerId === d.customerId && o.completedAt));
    expect(funnel).toMatchObject({ came: came.length, won: won.length, ready: ready.length });
    const steps = [funnel.came, funnel.talked, funnel.offered, funnel.won, funnel.ready];
    expect(steps).toEqual([...steps].sort((a, b) => b - a));
    expect(f.sources.reduce((n, s) => n + s.came, 0)).toBe(came.length);
    expect(f.sources.reduce((n, s) => n + s.value, 0)).toBe(total(won));
    expect(f.sources.map((s) => s.came)).toEqual(f.sources.map((s) => s.came).sort((a, b) => b - a));

    // Everything that was closed has a seller in the made-up data, so both add up to the same.
    expect(f.sellers.reduce((n, s) => n + s.value, 0)).toBe(f.sales.now.value);
    expect(f.sellers.map((s) => s.value)).toEqual(f.sellers.map((s) => s.value).sort((a, b) => b - a));
    expect(f.reasons.reduce((n, r) => n + r.count, 0)).toBe(f.sales.now.lost);

    const wins = fresh.filter((d) => d.column === "won" && inside(d.closedAt, span));
    expect(f.waits.win?.count ?? 0).toBe(wins.length);
    if (wins.length) {
      const expected = median(wins.map((d) => Number(d.closedAt) - Number(d.createdAt)));
      expect(Math.abs((f.waits.win?.ms ?? 0) - expected)).toBeLessThan(5);
    }
    const solved = rows.issues.filter((i) => i.status === "solved" && inside(i.solvedAt, span));
    expect(f.waits.solved?.count ?? 0).toBe(solved.length);
  });

  test("this month's money is what the collections page shows", async () => {
    const list = await received(gm, "month");
    const { money } = await companyFigures(gm, spanOf("month"));
    expect(money.now).toEqual({ amount: list.reduce((n, p) => n + p.amount, 0), count: list.length });
  });
  test("twelve months, and the last one is the month so far", async () => {
    const [months, year, month] = await Promise.all([
      companyMonths(gm),
      companyFigures(gm, spanOf("year")),
      companyFigures(gm, spanOf("month")),
    ]);
    expect(months.map((m) => m.month)).toEqual(Array.from({ length: 12 }, (_, i) => addMonths(monthOf(today), i - 11)));
    const sum = (key: "received" | "wonValue" | "ended" | "renewed") => months.reduce((n, m) => n + m[key], 0);
    expect(sum("received")).toBe(year.money.now.amount);
    expect(sum("wonValue")).toBe(year.sales.now.value);
    expect(sum("ended")).toBe(year.renewals.now.ended);
    expect(sum("renewed")).toBe(year.renewals.now.renewed);
    expect(months.at(-1)).toMatchObject({
      recurring: month.recurring.now.amount,
      received: month.money.now.amount,
      wonValue: month.sales.now.value,
    });
    // The made-up year has all of it, so nothing above passed by comparing zero with zero.
    for (const key of ["received", "wonValue", "ended", "renewed"] as const) expect(sum(key)).toBeGreaterThan(0);
  });
  test("nobody but the general manager", async () => {
    for (const key of ["sales.manager", "viewer", "collections", "sales"]) {
      const who = await actorFor(key);
      await expect(companyFigures(who, spanOf("month"))).rejects.toThrow();
      await expect(companyMonths(who)).rejects.toThrow();
    }
  });
});
