import { addDays, addMonths, cairoDay, earlierDay, monthOf, startOf } from "./dates";
import { counted, days } from "./plural";

/** What "أرقام الشركة" can look at. Both days are inside. */
export const SPANS = { month: "الشهر ده", last: "الشهر اللي فات", quarter: "آخر 3 شهور", year: "آخر 12 شهر" } as const;
export type SpanKey = keyof typeof SPANS;
export type Span = { from: string; to: string };
const MONTHS: Record<SpanKey, number> = { month: 1, last: 1, quarter: 3, year: 12 };

export const askedSpan = (value: unknown): SpanKey =>
  typeof value === "string" && Object.hasOwn(SPANS, value) ? (value as SpanKey) : "month";

/**
 * The stretch itself and the one before it. A month that is still running is compared with the same days of the month
 * before, never with a whole one.
 */
export function spanOf(key: SpanKey, today = cairoDay()): Span & { before: Span } {
  const months = MONTHS[key];
  const thisMonth = monthOf(today);
  if (key === "last") {
    const from = addMonths(thisMonth, -1);
    return { from, to: addDays(thisMonth, -1), before: { from: addMonths(from, -1), to: addDays(from, -1) } };
  }
  const from = addMonths(thisMonth, 1 - months);
  const before = { from: addMonths(from, -months), to: earlierDay(addMonths(today, -months), addDays(from, -1)) };
  return { from, to: today, before };
}
/** The moments a span begins and is over, for a column that is a time and not a day */
export const momentsOf = ({ from, to }: Span) => ({ start: startOf(from), end: startOf(addDays(to, 1)) });

/** The first days of the last twelve months, this one last */
export const lastMonths = (today = cairoDay()) =>
  Array.from({ length: 12 }, (_, i) => addMonths(monthOf(today), i - 11));

/** Percent up or down. Nothing to compare with means nothing to say. */
export const growth = (now: number, before: number) => (before > 0 ? ((now - before) / before) * 100 : null);
export const share = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : null);

const hours = (n: number) => counted(n, ["ساعة", "ساعتين", "ساعات", "ساعة"]);
/** How long something usually takes, in the unit a person would say it in */
export function formatWait(ms: number): string {
  const h = ms / 3_600_000;
  if (h < 1) return "أقل من ساعة";
  return h < 36 ? hours(Math.round(h)) : days(Math.round(h / 24));
}
