import { addDays, cairoDay, startOf } from "./dates";
import { counted } from "./plural";

const DAY = 86_400_000;

/** What may wait only so long. The order is the order on the page: a customer nobody has comes first. */
export const DEADLINES = {
  owner: { label: "عميل من غير مسؤول", note: "من ساعة ما احتاج حد يستلمه", days: 1 },
  contact: { label: "أول تواصل مع عميل جديد", note: "من ساعة ما اتسلّم للموظف", days: 1 },
  suspension: { label: "حساب متعلّق", note: "من ساعة ما المشكلة اتسجّلت", days: 1 },
  issue: { label: "مشكلة تقنية تانية", note: "من ساعة ما المشكلة اتسجّلت", days: 3 },
  onboarding: { label: "التجهيز", note: "من ساعة ما العميل اشترى", days: 7 },
  renewal: { label: "اشتراك خلص ومحدش كلّم صاحبه", note: "من آخر يوم في الاشتراك أو آخر كلام معاه", days: 3 },
  task: { label: "مهمة متأخرة", note: "بعد موعدها", days: 2 },
  payment: { label: "دفعة متأخرة", note: "بعد موعدها أو بعد آخر تذكير", days: 5 },
} as const;
export type Deadline = keyof typeof DEADLINES;
export const DEADLINE_KEYS = Object.keys(DEADLINES) as Deadline[];

const wall = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo",
  dateStyle: "short",
  timeStyle: "medium",
  hourCycle: "h23",
});
/** The clock on the wall in Cairo, as if it were UTC: calendar arithmetic without looking anything up per day */
const onTheWall = (at: Date) => Date.parse(`${wall.format(at).replace(", ", "T")}Z`);
/** 1 January 1970 was a Thursday. */
const FIRST_WEEKDAY = 4;

/** Everything before `t` that was not on a day off. Whole weeks at once, then the days of the last one. */
function worked(t: number, off: readonly number[]) {
  const day = Math.floor(t / DAY);
  const weeks = Math.floor(day / 7);
  let days = weeks * (7 - off.length);
  for (let d = weeks * 7; d < day; d++) if (!off.includes((d + FIRST_WEEKDAY) % 7)) days++;
  return days * DAY + (off.includes((day + FIRST_WEEKDAY) % 7) ? 0 : t - day * DAY);
}
/** BR-25: how long something has waited, in milliseconds, without the days nobody works. */
export const workingTime = (from: Date, to: Date, off: readonly number[]) =>
  from >= to ? 0 : worked(onTheWall(to), off) - worked(onTheWall(from), off);

export const isDayOff = (day: string, off: readonly number[]) => off.includes(new Date(day).getUTCDay());
/** The moment a day that was given as a deadline is over */
export const dayAfter = (day: string) => startOf(addDays(day, 1));
export const laterOf = (...times: (Date | null | undefined)[]) =>
  new Date(Math.max(...times.map((t) => t?.getTime() ?? 0)));

const cairoHour = (at: Date) => Math.floor((onTheWall(at) % DAY) / 3_600_000);
/** When it makes sense to tell anybody: a working day, from eight to eight */
export const isWorkTime = (now: Date, off: readonly number[]) =>
  !isDayOff(cairoDay(now), off) && cairoHour(now) >= 8 && cairoHour(now) < 20;

/** When the next working day begins, or today's if it has not yet. At least one day a week is one. */
export function nextOpening(now: Date, off: readonly number[]): Date {
  let day = cairoDay(now);
  if (cairoHour(now) >= 8) day = addDays(day, 1);
  while (isDayOff(day, off)) day = addDays(day, 1);
  return new Date(startOf(day).getTime() + 8 * 3_600_000);
}

const hours = (n: number) => counted(n, ["ساعة", "ساعتين", "ساعات", "ساعة"]);
export const workDays = (n: number) => counted(n, ["يوم شغل", "يومين شغل", "أيام شغل", "يوم شغل"]);
export const formatWorkTime = (ms: number) =>
  ms < DAY ? hours(Math.max(1, Math.floor(ms / 3_600_000))) : workDays(Math.floor(ms / DAY));

/** BR-24: 1 = past the limit, 2 = past twice the limit, 0 = still in time or not watched */
export const levelOf = (waited: number, days: number): 0 | 1 | 2 =>
  days === 0 || waited < days * DAY ? 0 : waited < 2 * days * DAY ? 1 : 2;
