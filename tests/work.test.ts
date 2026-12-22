import { describe, expect, test } from "vitest";
import { startOf, weekOf } from "@/lib/dates";
import { LEVEL } from "@/lib/labels";
import { LEVELS, reaches } from "@/lib/reach";
import { type Candidate, shareOut } from "@/lib/share";
import { byRank, digest, notNow, RANK, suggested, type Work } from "@/lib/work";

const person = (id: string, load: number, more: Partial<Candidate> = {}): Candidate => ({
  id,
  name: id,
  functions: ["operations"],
  load,
  away: false,
  ...more,
});
const items = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ customerId: String(i), slot: "operations" as const }));

describe("BR-18: sharing by load", () => {
  test("the least loaded gets the next one, counting what was just handed out", () =>
    expect(shareOut(items(4), [person("a", 5), person("b", 3)])).toEqual(["b", "b", "a", "b"]));
  test("nobody on leave gets any, however free they are", () =>
    expect(shareOut(items(2), [person("a", 9), person("b", 0, { away: true })])).toEqual(["a", "a"]));
  test("only somebody of that job", () =>
    expect(shareOut(items(1), [person("a", 9), person("b", 0, { functions: ["sales"] })])).toEqual(["a"]));
  test("with nobody to give it to, it stays where it is", () => {
    expect(shareOut(items(1), [])).toEqual([null]);
    expect(shareOut(items(1), [person("a", 0, { away: true })])).toEqual([null]);
  });
});

const work = (key: string, rank: number, more: Partial<Work> = {}): Work => ({
  key,
  kind: "task",
  id: key,
  title: key,
  why: "",
  tip: "",
  customer: null,
  href: "/",
  rank,
  instead: null,
  ...more,
});
describe("what comes first", () => {
  test("a suspended account, then nobody responsible, then late work, then today's", () => {
    const ranks = [RANK.issue("suspension", "open"), RANK.unowned(3), RANK.task(4), RANK.task(0), RANK.task(null)];
    expect([...ranks].sort((a, b) => b - a)).toEqual(ranks);
  });
  test("the later it is, the higher, but never above a customer with nobody", () => {
    expect(RANK.task(5)).toBeGreaterThan(RANK.task(1));
    expect(RANK.task(400)).toBeLessThan(RANK.unowned(0));
  });
  test("a new lead waits less than a quiet one", () =>
    expect(RANK.deal(false, 1)).toBeGreaterThan(RANK.deal(true, 10)));
  test("'not useful' moves the suggestion on and leaves the list alone", () => {
    const list = [work("task:a", 1), work("task:b", 9)].sort(byRank);
    expect(suggested(list, new Set())?.key).toBe("task:b");
    expect(suggested(list, new Set([notNow("task:b")]))?.key).toBe("task:a");
    expect(suggested(list, new Set(list.map((w) => notNow(w.key))))).toBeNull();
  });
  test("the summary counts from the same list", () => {
    const lines = digest([work("a", RANK.task(3)), work("b", RANK.task(0)), work("c", RANK.task(null))], [], {
      away: ["ندى"],
      covering: [{ name: "كريم", until: "3 يناير" }],
    }).map((l) => l.text);
    expect(lines).toEqual([
      "إنت بديل كريم لحد 3 يناير، وشغله ظاهر عندك",
      "مهمة واحدة فات موعدها",
      "مهمة واحدة موعدها النهارده",
      "في إجازة النهارده: ندى",
    ]);
  });
});

test("the week starts on Sunday, the day at midnight in Cairo, also in summer time", () => {
  expect(weekOf("2026-12-22")).toBe("2026-12-20");
  expect(weekOf("2026-12-20")).toBe("2026-12-20");
  expect(startOf("2026-12-22").toISOString()).toBe("2026-12-21T22:00:00.000Z");
  expect(startOf("2026-07-01").toISOString()).toBe("2026-06-30T21:00:00.000Z");
});

test("the permissions page says what the policy does", () => {
  expect(LEVELS).toEqual(Object.keys(LEVEL));
  const row = (label: string) => reaches().find((r) => r.label === label)?.by;
  expect(row("يشوف العملاء وملفاتهم")).toEqual(["all", "department", "department", "own"]);
  expect(row("يوزّع العملاء على الموظفين")).toEqual(["all", "department", "none", "none"]);
  expect(row("يشوف ساعات الشغل")).toEqual(["all", "department", "own", "own"]);
  expect(row("يصحّح ساعات الشغل")).toEqual(["all", "department", "none", "none"]);
  expect(row("يشوف أرقام الشركة")).toEqual(["all", "none", "none", "none"]);
  expect(row("يغيّر الصلاحية أو القسم")).toEqual(["all", "none", "none", "none"]);
  expect(row("يأكد استلام الفلوس")).toEqual(["all", "department", "none", "none"]);
});
