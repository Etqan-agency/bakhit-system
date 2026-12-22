import { cairoDay, formatDay } from "./dates";
import type { Stage } from "./labels";
import { days, issues, requirements, tasks } from "./plural";

/** BR-14 */
export const FOLLOW_UP_AFTER_DAYS = 3;

/** Whole calendar days from `from` to `to`, both YYYY-MM-DD. Negative when `to` has passed. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
export const daysSince = (at: Date, now = new Date()) => daysBetween(cairoDay(at), cairoDay(now));

type Talk = { column: string; needsFollowUp: boolean; lastContactAt: Date | null; createdAt: Date };
/** BR-14, always computed on the spot so a card is never behind the clock. `quick.due` is its SQL twin. */
export const isDue = (d: Talk, now = new Date()) =>
  d.column === "follow_up" &&
  (d.needsFollowUp || daysSince(d.lastContactAt ?? d.createdAt, now) > FOLLOW_UP_AFTER_DAYS);

type Term = { endsOn: string | null; renewal: string };
/** BR-09: past its last day and not renewed. Nothing new is started until it is. */
export const isExpired = (term: Term | null | undefined, now = new Date()) =>
  Boolean(term?.endsOn && term.endsOn < cairoDay(now) && term.renewal !== "renewed");

/** The four steps every customer walks, and where this one stands. `at` = 4 means finished. */
export function journey(stage: Stage): { steps: string[]; at: number } {
  const last = stage === "one_time" || stage === "done" ? "تم" : "الاشتراك";
  const at = { sales: 0, onboarding: 1, operations: 2, one_time: 2, subscription: 3, done: 4 }[stage];
  return { steps: ["المبيعات", "التجهيز", "التشغيل", last], at };
}

export type Situation = {
  stage: Stage;
  hasResponsible: boolean;
  deal: { column: "new" | "follow_up" | "won" | "lost"; lastContactAt: Date | null; needsFollowUp: boolean } | null;
  onboarding: { column: string; waitingFor: string | null; missing: number } | null;
  tasks: { open: number; late: number };
  issues: { open: number; unclaimed: number };
  expired: boolean;
  endsOn: string | null;
};

/** One plain sentence: what should happen now. */
export function nextStep(s: Situation, now = new Date()): string {
  switch (s.stage) {
    case "sales": {
      if (s.deal?.column === "lost") return "الصفقة اتقفلت خاسرة. لو العميل رجع، ترجع للمتابعة.";
      if (!s.hasResponsible) return "محتاج مندوب مبيعات يستلمه.";
      if (!s.deal?.lastContactAt) return "كلّمه لأول مرة وسجّل التواصل.";
      const quiet = daysSince(s.deal.lastContactAt, now);
      if (quiet > FOLLOW_UP_AFTER_DAYS) return `محدش كلّمه من ${days(quiet)}. اتصل بيه.`;
      return s.deal.needsFollowUp ? "متعلّم عليه إنه محتاج متابعة. كلّمه." : "كمّل المتابعة لحد ما ياخد قراره.";
    }
    case "onboarding":
      if (!s.hasResponsible) return "محتاج حد من التجهيز يستلمه.";
      if (s.onboarding?.waitingFor) return `مستنيين من العميل: ${s.onboarding.waitingFor}.`;
      return s.onboarding?.missing
        ? `اجمع ${requirements(s.onboarding.missing)} لسه ما وصلش.`
        : "كل المتطلبات وصلت. اقفل التجهيز.";
    case "operations":
    case "one_time":
      if (s.expired) return "الاشتراك انتهى. لازم يتجدد قبل أي شغل جديد.";
      if (!s.hasResponsible) return "محتاج مسؤول تشغيل يستلمه.";
      if (s.tasks.late) return `فيه ${tasks(s.tasks.late)} متأخرة. ابدأ بيها.`;
      if (s.issues.unclaimed) return `فيه ${issues(s.issues.unclaimed)} محتاجة أخصائي يستلمها.`;
      if (s.issues.open) return `الأخصائي شغّال على ${issues(s.issues.open)}.`;
      if (s.tasks.open) return `فاضل ${tasks(s.tasks.open)}.`;
      return s.stage === "one_time" ? "مفيش شغل مفتوح. لو الخدمة خلصت، اقفلها." : "مفيش مهام مفتوحة. ضيف اللي جاي.";
    case "subscription": {
      if (!s.endsOn) return "الاشتراك لسه ما بدأش.";
      const left = daysBetween(cairoDay(now), s.endsOn);
      if (left < 0) return `الاشتراك خلص من ${days(-left)}. كلّمه على التجديد.`;
      if (left === 0) return "الاشتراك بيخلص النهارده. كلّمه على التجديد.";
      if (left <= 30) return `فاضل ${days(left)} على نهاية الاشتراك. ابدأ كلام التجديد.`;
      return `الاشتراك شغال لحد ${formatDay(new Date(s.endsOn), true)}.`;
    }
    case "done":
      return "خلصنا شغلنا مع العميل ده.";
  }
}

export type Gap = "phone" | "service" | "branch" | "receipt";
const GAPS: Record<Gap, string> = {
  phone: "رقم موبايل لجهة الاتصال الأساسية",
  service: "الخدمة المطلوبة",
  branch: "بيانات الفروع",
  receipt: "إيصال الدفع",
};

/** What is still missing before the file counts as complete. */
export function fileGaps(f: { phone: boolean; services: number; branches: number; won: boolean; receipt: boolean }) {
  const missing: Gap[] = [];
  if (!f.phone) missing.push("phone");
  if (!f.services) missing.push("service");
  if (!f.branches) missing.push("branch");
  if (f.won && !f.receipt) missing.push("receipt");
  return missing.map((key) => ({ key, label: GAPS[key] }));
}
