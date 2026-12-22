import { SLOT, type Slot } from "./labels";
import { formatPounds } from "./money";

type Terms = { plan: string; value: number };
type Requirement = { label: string; branch: string | null };
const terms = (t: Terms) => `${t.plan} بقيمة ${formatPounds(t.value)} ج.م`;
const requirement = (r: Requirement) => (r.branch ? `${r.label} (${r.branch})` : r.label);

/** Every kind of entry in the Full Story and what it carries. Add here first, then record it. */
export type EventData = {
  "user.approved": { userId: string; name: string };
  "user.rejected": { userId: string; name: string };
  "user.joined_by_invitation": { userId: string; name: string };
  "customer.created": { source: string };
  "customer.assigned": { slot: Slot; userId: string; name: string };
  "customer.claimed": { slot: Slot };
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
  "deal.receipt_added": { name: string };
  "lead.repeated": Record<string, never>;
  "deal.follow_up": Record<string, never>;
  "deal.reopened": Record<string, never>;
  "deal.offer_changed": { plan: string | null; value: number | null };
  "deal.won": { value: number; plan: string };
  "deal.corrected": { before: Terms; after: Terms };
  "deal.lost": { reason: string };
  "payment.confirmed": { amount: number };
  "onboarding.waiting": { for: string };
  "onboarding.resumed": Record<string, never>;
  "onboarding.completed": Record<string, never>;
  "requirement.added": Requirement;
  "requirement.received": Requirement;
  "requirement.reverted": Requirement;
  "requirement.dropped": Requirement;
  "subscription.started": { startsOn: string; endsOn: string };
};
export type EventType = keyof EventData;

const sentences: { [K in EventType]: (d: EventData[K]) => string } = {
  "user.approved": (d) => `فعّل حساب ${d.name}`,
  "user.rejected": (d) => `رفض طلب انضمام ${d.name}`,
  "user.joined_by_invitation": () => "انضم للفريق بدعوة",
  "customer.created": (d) => (d.source === "website" ? "عميل جديد وصل من الموقع" : "ضاف العميل"),
  "customer.assigned": (d) => `خلّى ${d.name} ${SLOT[d.slot]}`,
  "customer.claimed": (d) => `استلم العميل: ${SLOT[d.slot]}`,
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
  "deal.receipt_added": (d) => `رفع إيصال الدفع: ${d.name}`,
  "lead.repeated": () => "العميل بعت طلب جديد من الموقع",
  "deal.follow_up": () => "بدأ المتابعة",
  "deal.reopened": () => "رجّع الصفقة للمتابعة",
  "deal.offer_changed": (d) =>
    `عدّل العرض: ${[d.plan, d.value !== null && `${formatPounds(d.value)} ج.م`].filter(Boolean).join(" بقيمة ") || "من غير خطة ولا قيمة"}`,
  "deal.won": (d) => `كسب الصفقة: ${terms(d)}`,
  "deal.corrected": (d) => `صحّح الصفقة من ${terms(d.before)} لـ ${terms(d.after)}`,
  "deal.lost": (d) => `قفل الصفقة خاسرة: ${d.reason}`,
  "payment.confirmed": (d) => `أكّد استلام ${formatPounds(d.amount)} ج.م`,
  "onboarding.waiting": (d) => `مستني من العميل: ${d.for}`,
  "onboarding.resumed": () => "رجّع التجهيز للشغل",
  "onboarding.completed": () => "خلّص التجهيز",
  "requirement.added": (d) => `طلب من العميل: ${requirement(d)}`,
  "requirement.received": (d) => `استلم ${requirement(d)}`,
  "requirement.reverted": (d) => `رجّع «${requirement(d)}» لسه ما وصلش`,
  "requirement.dropped": (d) => `شال «${requirement(d)}» من المطلوب`,
  "subscription.started": () => "الاشتراك بدأ والتاريخ اتقفل",
};

export function describeEvent(type: string, data: unknown): string {
  const sentence = sentences[type as EventType] as ((d: unknown) => string) | undefined;
  return sentence ? sentence(data) : type;
}
