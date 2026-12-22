export const TIME_ZONE = "Africa/Cairo";
const LOCALE = "ar-EG-u-nu-latn";

const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE });

/** Calendar day in Cairo as YYYY-MM-DD */
export const cairoDay = (at: Date = new Date()): string => dayKey.format(at);

/** Calendar months later. 31 January + 1 month is 28 February, not 3 March. */
export function addMonths(day: string, months: number): string {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  const lastOfMonth = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(date, lastOfMonth))).toISOString().slice(0, 10);
}
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
}

const cairoHour = (at: Date) =>
  Number(at.toLocaleString("en-US", { timeZone: TIME_ZONE, hour: "numeric", hourCycle: "h23" }));
/** Nine in the morning in Cairo on that day. Cairo is 2 hours ahead of UTC in winter and 3 in summer. */
export function morningOf(day: string): Date {
  const winter = new Date(`${day}T07:00:00Z`);
  return cairoHour(winter) === 9 ? winter : new Date(`${day}T06:00:00Z`);
}
/** Midnight in Cairo at the start of that day */
export const startOf = (day: string): Date => new Date(morningOf(day).getTime() - 9 * 3_600_000);
/** The Sunday this working week began */
export const weekOf = (day: string): string => addDays(day, -new Date(day).getUTCDay());

/** "3:05 م" */
export const formatTime = (at: Date): string =>
  at.toLocaleTimeString(LOCALE, { timeZone: TIME_ZONE, hour: "numeric", minute: "2-digit" });

/** Of two YYYY-MM-DD days. They sort like the calendar. */
export const laterDay = (a: string, b: string) => [a, b].sort()[1] as string;
export const earlierDay = (a: string, b: string) => [a, b].sort()[0] as string;

export const formatDay = (at: Date, withYear = false): string =>
  at.toLocaleDateString(LOCALE, {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: "long",
    ...(withYear && { year: "numeric" }),
  });

/** "نوفمبر 2026" for a day in it, YYYY-MM-DD */
export const formatMonth = (day: string): string =>
  new Date(day).toLocaleDateString(LOCALE, { timeZone: "UTC", month: "long", year: "numeric" });
/** The first day of the month `day` falls in */
export const monthOf = (day: string): string => `${day.slice(0, 7)}-01`;

export const formatWeekday = (at: Date): string =>
  at.toLocaleDateString(LOCALE, { timeZone: TIME_ZONE, weekday: "long", day: "numeric", month: "long" });

export function greeting(at: Date = new Date()): string {
  const hour = cairoHour(at);
  return hour >= 4 && hour < 12 ? "صباح الخير" : "مساء الخير";
}

const relative = new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto" });
export function timeAgo(at: Date, now: Date = new Date()): string {
  const minutes = Math.round((at.getTime() - now.getTime()) / 60_000);
  if (Math.abs(minutes) < 60) return relative.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return relative.format(hours, "hour");
  return relative.format(Math.round(hours / 24), "day");
}
