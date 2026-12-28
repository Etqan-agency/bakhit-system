import type { IssueStatus, IssueType, Slot } from "./labels";
import type { Need } from "./needs";
import {
  announcements,
  customers,
  days,
  deals,
  issues,
  notices,
  payments,
  reminders,
  renewals,
  reports,
  tasks,
  waiting,
} from "./plural";

export type WorkKind =
  "unowned" | "waiting" | "applicants" | "issue" | "task" | "deal" | "renewal" | "payment" | "onboarding" | "report";

/** One thing to do today. Computed from the state of the customers, so it leaves the list when it is really done. */
export type Work = {
  /** `<kind>:<id>`, also what a snooze is remembered by */
  key: string;
  kind: WorkKind;
  id: string;
  title: string;
  /** why it is here */
  why: string;
  /** what the "now" card suggests */
  tip: string;
  customer: { id: string; name: string } | null;
  href: string;
  /** the higher, the sooner */
  rank: number;
  /** for `unowned` and `waiting`: the role nobody holds */
  slot?: Slot;
  /** for `issue` */
  status?: IssueStatus;
  /** the colleague on leave whose work this is */
  instead: string | null;
};

/** What the clock can be started on from the board: work with a customer that is really theirs to do. */
export function timedBy({ kind, id, customer }: Pick<Work, "kind" | "id" | "customer">) {
  if (!customer || ["unowned", "waiting", "applicants", "payment"].includes(kind)) return null;
  return { customerId: customer.id, taskId: kind === "task" ? id : null };
}

const upTo = (n: number, most: number) => Math.min(Math.max(n, 0), most);

/**
 * What comes first. A customer who is losing money or has nobody at all beats somebody's own list; then what is
 * late, by how late; then what is due today; then what can wait. Every number of the ranking is in this place.
 */
export const RANK = {
  issue: (type: IssueType, status: IssueStatus) => (type === "suspension" ? 96 : 80) + (status === "open" ? 2 : 0),
  unowned: (longestWait: number) => 88 + upTo(longestWait, 6),
  /** `left` is negative once the term is over */
  renewal: (left: number) => (left < 0 ? 87 : left <= 7 ? 84 - upTo(left, 7) / 2 : 60),
  /** null: no day was set */
  task: (late: number | null) => (late === null ? 30 : late > 0 ? 74 + upTo(late, 10) / 2 : 65),
  deal: (contacted: boolean, quiet: number) => (contacted ? 70 + upTo(quiet, 10) / 2 : quiet > 0 ? 82 : 72),
  payment: (late: number) => (late > 0 ? 66 + upTo(late, 20) / 5 : 50),
  onboarding: (missing: number, waited: number) => (missing === 0 ? 68 : 48 + upTo(waited, 14)),
  applicants: 63,
  waiting: (longestWait: number) => 52 + upTo(longestWait, 6),
  report: (toReview: boolean, dayOfMonth: number) => (toReview ? 56 : 44) + (dayOfMonth > 5 ? 10 : 0),
};
export const byRank = (a: Work, b: Work) => b.rank - a.rank || a.title.localeCompare(b.title, "ar");

/** "غير مفيدة": it stays on the list but is not suggested as the first thing again today. */
export const notNow = (key: string) => `now:${key}`;
export const suggested = (work: Work[], put: ReadonlySet<string>): Work | null =>
  work.find((w) => !put.has(notNow(w.key))) ?? null;

/** What is missing, after "3 عملاء" */
export const MISSING: Record<Slot, string> = {
  sales: "بلا مسؤول مبيعات",
  onboarding: "بانتظار استلام التجهيز",
  account_manager: "بلا مدير حساب",
  operations: "بلا مسؤول تشغيل",
  technical: "بمشكلة بلا أخصائي",
};
/** Where the queue of that role is */
export const QUEUE: Record<Slot, string> = {
  sales: "/pipeline/sales",
  onboarding: "/pipeline/onboarding",
  account_manager: "/pipeline/accounts?tab=queue",
  operations: "/pipeline/operations?tab=queue",
  technical: "/pipeline/issues",
};

type Around = {
  /** colleagues on leave today */
  away: string[];
  /** whose work this person has while they are on leave */
  covering: { name: string; until: string }[];
};
export type DigestLine = { key: string; text: string; href: string | null };
/** "ملخص الصباح": the day in a few lines, counted from the same list the board shows. */
export function digest(work: Work[], needs: Need[], { away, covering }: Around): DigestLine[] {
  const of = (kind: WorkKind) => work.filter((w) => w.kind === kind);
  const lines: DigestLine[] = [];
  const say = (key: string, n: number, text: (n: number) => string, href: string | null = null) => {
    if (n) lines.push({ key, text: text(n), href });
  };
  for (const { name, until } of covering) {
    lines.push({ key: `cover:${name}`, text: `إنت بديل ${name} لحد ${until}، وشغله ظاهر عندك`, href: null });
  }
  for (const w of of("unowned")) lines.push({ key: w.key, text: w.title, href: "/board/team" });
  for (const w of of("waiting")) lines.push({ key: w.key, text: w.title, href: w.href });
  const late = of("task").filter((t) => t.rank >= RANK.task(1));
  say("late", late.length, (n) => `${tasks(n)} فات موعدها`, "/pipeline/operations?tab=tasks");
  const today = of("task").filter((t) => t.rank === RANK.task(0));
  say("today", today.length, (n) => `${tasks(n)} موعدها النهارده`, "/pipeline/operations?tab=tasks");
  say("issues", of("issue").length, (n) => `${issues(n)} مفتوحة معاك`, "/pipeline/issues");
  say("deals", of("deal").length, (n) => `${deals(n)} مستنية مكالمة منك`, "/pipeline/sales");
  say("renewals", of("renewal").length, (n) => `${renewals(n)} محتاج كلام مع العميل`, "/pipeline/accounts");
  say("payments", of("payment").length, (n) => `${payments(n)} جه وقتها ولسه ما وصلتش`, "/collections");
  say("onboarding", of("onboarding").length, (n) => `${customers(n)} في التجهيز معاك`, "/pipeline/onboarding");
  say("reports", of("report").length, (n) => `${reports(n)} مستني منك`);
  say("applicants", of("applicants").length && 1, () => of("applicants")[0]?.title ?? "", "/team/members");
  say("notes", needs.filter((n) => n.kind === "note").length, (n) => `${waiting(n)} من زمايلك مستنية رد`);
  const news = needs.filter((n) => n.kind === "announcement");
  say(
    "announcements",
    news.length,
    (n) => `${announcements(n)} لسه ما اطّلعتش ${n === 1 ? "عليه" : "عليها"}`,
    news[0]?.href,
  );
  say("notices", needs.filter((n) => n.kind === "notice").length, (n) => `${notices(n)} في «يحتاجك»`);
  say(
    "reminders",
    needs.filter((n) => n.kind === "reminder").length,
    (n) => `${reminders(n)} جه ${n === 1 ? "وقته" : "وقتها"}`,
  );
  if (away.length) lines.push({ key: "away", text: `في إجازة النهارده: ${away.join("، ")}`, href: null });
  return lines;
}

export const sinceDays = (n: number) => (n <= 0 ? "من النهارده" : `من ${days(n)}`);
