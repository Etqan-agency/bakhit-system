import { formatDay, formatMonth } from "./dates";
import { FUNCTION, ISSUE, type IssueType, type JobFunction, LEVEL, type Level, SLOT, type Slot } from "./labels";
import { formatPounds } from "./money";

type Terms = { plan: string; value: number };
type Task = { title: string; branch: string | null };
type Issue = { title: string };
type Term = { startsOn: string; endsOn: string };
type Requirement = { label: string; branch: string | null };
const terms = (t: Terms) => `${t.plan} بقيمة ${formatPounds(t.value)} ج.م`;
const task = (t: Task) => (t.branch ? `${t.title} (${t.branch})` : t.title);
const term = (t: Term) => `من ${formatDay(new Date(t.startsOn), true)} لـ ${formatDay(new Date(t.endsOn), true)}`;
const due = (day: string | null) => (day ? formatDay(new Date(day)) : "من غير موعد");
const requirement = (r: Requirement) => (r.branch ? `${r.label} (${r.branch})` : r.label);

/** Every kind of entry in the Full Story and what it carries. Add here first, then record it. */
export type EventData = {
  "user.approved": { userId: string; name: string };
  "user.rejected": { userId: string; name: string };
  "user.joined_by_invitation": { userId: string; name: string };
  "user.updated": {
    userId: string;
    name: string;
    level?: { from: Level; to: Level };
    department?: { from: string | null; to: string | null };
    functions?: { from: JobFunction[]; to: JobFunction[] };
  };
  "user.disabled": { userId: string; name: string };
  "user.enabled": { userId: string; name: string };
  "user.two_factor_on": { userId: string; name: string };
  "user.two_factor_off": { userId: string; name: string };
  /** by a manager, or from the server when `actorId` is null */
  "user.two_factor_reset": { userId: string; name: string };
  "user.invited": { name: string; email: string };
  "invitation.revoked": { name: string; email: string };
  "leave.added": { userId: string; name: string; startsOn: string; endsOn: string; substitute: string | null };
  "leave.removed": { userId: string; name: string; startsOn: string; endsOn: string };
  /** the system ended a shift nobody ended (BR-23) */
  "time.forgotten": { userId: string; name: string; day: string; at: string };
  /** BR-22. `before` null: it was missing. `after` null: it was taken out. */
  "time.corrected": {
    userId: string;
    name: string;
    day: string;
    before: string | null;
    after: string | null;
    reason: string;
  };
  /** a manager opened the board of an employee as they see it */
  "board.viewed": { userId: string; name: string };
  /** BR-24, by the system */
  "deadline.passed": { what: string; waited: string; limit: string };
  "settings.changed": { what: string };
  "customer.created": { source: string };
  "customer.assigned": { slot: Slot; userId: string; name: string };
  "customer.claimed": { slot: Slot };
  "customer.released": { slot: Slot; name: string };
  "customer.renamed": { from: string; to: string };
  "contact.added": { name: string };
  "contact.updated": { name: string };
  "contact.removed": { name: string };
  "branch.added": { name: string };
  "branch.updated": { name: string };
  "branch.removed": { name: string };
  "service.added": { name: string };
  "service.removed": { name: string };
  "file.added": { name: string };
  /** together with the message it was sent in */
  "file.removed": { name: string };
  "deal.receipt_added": { name: string };
  "lead.repeated": Record<string, never>;
  "deal.follow_up": Record<string, never>;
  "deal.reopened": Record<string, never>;
  "deal.offer_changed": { plan: string | null; value: number | null };
  "deal.won": { value: number; plan: string };
  "deal.corrected": { before: Terms; after: Terms };
  "deal.lost": { reason: string };
  "payment.confirmed": { amount: number; method?: string };
  "payment.reverted": { amount: number };
  "payment.reminded": { amount: number; dueOn: string };
  "onboarding.waiting": { for: string };
  "onboarding.resumed": Record<string, never>;
  "onboarding.completed": Record<string, never>;
  "requirement.added": Requirement;
  "requirement.received": Requirement;
  "requirement.reverted": Requirement;
  "requirement.dropped": Requirement;
  "task.added": Task & { dueOn: string | null };
  "task.done": Task;
  "task.undone": Task;
  "task.moved": Task & { from: string | null; to: string | null };
  "task.removed": Task;
  "issue.raised": Issue & { type: IssueType };
  "issue.started": Issue;
  "issue.solved": Issue;
  "issue.reopened": Issue;
  "service.finished": Record<string, never>;
  "service.resumed": Record<string, never>;
  "subscription.started": Term;
  "subscription.exception": { before: Term; after: Term; reason: string };
  "subscription.ended": Record<string, never>;
  "renewal.followed_up": { note: string };
  "renewal.refused": { reason: string };
  "renewal.done": Terms & Term;
  "report.ready": { period: string };
  "report.returned": { period: string; note: string };
  "report.sent": { period: string };
};
export type EventType = keyof EventData;

const hats = (fns: JobFunction[]) => fns.map((f) => FUNCTION[f]).join("، ") || "من غير وظيفة";

const sentences: { [K in EventType]: (d: EventData[K]) => string } = {
  "user.approved": (d) => `فعّل حساب ${d.name}`,
  "user.rejected": (d) => `رفض طلب انضمام ${d.name}`,
  "user.joined_by_invitation": () => "انضم للفريق بدعوة",
  "user.updated": (d) =>
    `عدّل ${d.name}: ${[
      d.level && `الصلاحية من ${LEVEL[d.level.from]} لـ ${LEVEL[d.level.to]}`,
      d.department && `القسم من ${d.department.from ?? "كل الأقسام"} لـ ${d.department.to ?? "كل الأقسام"}`,
      d.functions && `الوظائف بقت ${hats(d.functions.to)}`,
    ]
      .filter(Boolean)
      .join("، ")}`,
  "user.disabled": (d) => `وقّف حساب ${d.name}`,
  "user.enabled": (d) => `رجّع حساب ${d.name}`,
  "user.two_factor_on": () => "شغّل الدخول بخطوتين لحسابه",
  "user.two_factor_off": () => "وقّف الدخول بخطوتين لحسابه",
  "user.two_factor_reset": (d) => `صفّر الدخول بخطوتين لـ ${d.name}`,
  "user.invited": (d) => `دعا ${d.name} (${d.email})`,
  "invitation.revoked": (d) => `لغى دعوة ${d.name}`,
  "leave.added": (d) => `سجّل إجازة ${d.name} ${term(d)}${d.substitute ? `، والبديل ${d.substitute}` : ""}`,
  "leave.removed": (d) => `لغى إجازة ${d.name} ${term(d)}`,
  "time.forgotten": (d) => `${d.name} ما سجّلش انصراف يوم ${due(d.day)}، فاتقفل على آخر حركة: ${d.at}`,
  "time.corrected": (d) =>
    `عدّل وقت ${d.name} يوم ${due(d.day)}: ${[d.before ?? "ما كانش متسجّل", d.after ?? "اتشال"].join(" ← ")}. السبب: ${d.reason}`,
  "board.viewed": (d) => `فتح لوحة ${d.name}`,
  "deadline.passed": (d) => `عدّى الوقت المسموح: ${d.what}. بقاله ${d.waited}، والحد ${d.limit}`,
  "settings.changed": (d) => d.what,
  "customer.created": (d) => (d.source === "website" ? "عميل جديد وصل من الموقع" : "ضاف العميل"),
  "customer.assigned": (d) => `خلّى ${d.name} ${SLOT[d.slot]}`,
  "customer.claimed": (d) => `استلم العميل: ${SLOT[d.slot]}`,
  "customer.released": (d) => `${d.name} خلّص دوره: ${SLOT[d.slot]}`,
  "customer.renamed": (d) => `غيّر اسم العميل من «${d.from}» لـ «${d.to}»`,
  "contact.added": (d) => `ضاف جهة اتصال: ${d.name}`,
  "contact.updated": (d) => `عدّل بيانات ${d.name}`,
  "contact.removed": (d) => `شال جهة الاتصال ${d.name}`,
  "branch.added": (d) => `ضاف ${d.name}`,
  "branch.updated": (d) => `عدّل ${d.name}`,
  "branch.removed": (d) => `شال ${d.name}`,
  "service.added": (d) => `ضاف خدمة ${d.name}`,
  "service.removed": (d) => `شال خدمة ${d.name}`,
  "file.added": (d) => `رفع ملف ${d.name}`,
  "file.removed": (d) => `مسح ملف ${d.name}`,
  "deal.receipt_added": (d) => `رفع إيصال الدفع: ${d.name}`,
  "lead.repeated": () => "العميل بعت طلب جديد من الموقع",
  "deal.follow_up": () => "بدأ المتابعة",
  "deal.reopened": () => "رجّع الصفقة للمتابعة",
  "deal.offer_changed": (d) =>
    `عدّل العرض: ${[d.plan, d.value !== null && `${formatPounds(d.value)} ج.م`].filter(Boolean).join(" بقيمة ") || "من غير خطة ولا قيمة"}`,
  "deal.won": (d) => `كسب الصفقة: ${terms(d)}`,
  "deal.corrected": (d) => `صحّح الصفقة من ${terms(d.before)} لـ ${terms(d.after)}`,
  "deal.lost": (d) => `قفل الصفقة خاسرة: ${d.reason}`,
  "payment.confirmed": (d) => `أكّد استلام ${formatPounds(d.amount)} ج.م${d.method ? ` (${d.method})` : ""}`,
  "payment.reverted": (d) => `لغى تأكيد استلام ${formatPounds(d.amount)} ج.م`,
  "payment.reminded": (d) => `فكّر العميل بدفعة ${formatPounds(d.amount)} ج.م، موعدها ${due(d.dueOn)}`,
  "onboarding.waiting": (d) => `مستني من العميل: ${d.for}`,
  "onboarding.resumed": () => "رجّع التجهيز للشغل",
  "onboarding.completed": () => "خلّص التجهيز",
  "requirement.added": (d) => `طلب من العميل: ${requirement(d)}`,
  "requirement.received": (d) => `استلم ${requirement(d)}`,
  "requirement.reverted": (d) => `رجّع «${requirement(d)}» لسه ما وصلش`,
  "requirement.dropped": (d) => `شال «${requirement(d)}» من المطلوب`,
  "task.added": (d) => `ضاف مهمة: ${task(d)}${d.dueOn ? `، موعدها ${due(d.dueOn)}` : ""}`,
  "task.done": (d) => `خلّص مهمة: ${task(d)}`,
  "task.undone": (d) => `رجّع مهمة لسه ما خلصتش: ${task(d)}`,
  "task.moved": (d) => `غيّر موعد «${task(d)}» من ${due(d.from)} لـ ${due(d.to)}`,
  "task.removed": (d) => `شال مهمة: ${task(d)}`,
  "issue.raised": (d) => `رفع مشكلة ${ISSUE[d.type]}: ${d.title}`,
  "issue.started": (d) => `بدأ يحل: ${d.title}`,
  "issue.solved": (d) => `حل المشكلة: ${d.title}`,
  "issue.reopened": (d) => `المشكلة رجعت تاني: ${d.title}`,
  "service.finished": () => "قفل الخدمة: كل الشغل خلص",
  "service.resumed": () => "رجّع الخدمة للتشغيل",
  "subscription.started": () => "الاشتراك بدأ والتاريخ اتقفل",
  "subscription.exception": (d) =>
    `استثناء إداري: الاشتراك بقى ${term(d.after)} بدل ${term(d.before)}. السبب: ${d.reason}`,
  "subscription.ended": () => "الاشتراك خلص من غير تجديد، والشغل اتقفل",
  "renewal.followed_up": (d) => `كلّم العميل على التجديد: ${d.note}`,
  "renewal.refused": (d) => `العميل رفض التجديد: ${d.reason}`,
  "renewal.done": (d) => `جدّد الاشتراك: ${terms(d)}، ${term(d)}`,
  "report.ready": (d) => `كتب تقرير ${formatMonth(d.period)}`,
  "report.returned": (d) => `رجّع تقرير ${formatMonth(d.period)} للتشغيل: ${d.note}`,
  "report.sent": (d) => `بعت تقرير ${formatMonth(d.period)} للعميل`,
};

export function describeEvent(type: string, data: unknown): string {
  const sentence = sentences[type as EventType] as ((d: unknown) => string) | undefined;
  return sentence ? sentence(data) : type;
}
