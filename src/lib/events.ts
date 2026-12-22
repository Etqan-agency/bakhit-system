import { SLOT, type Slot } from "./labels";
import { formatPounds } from "./money";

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
  "service.added": { name: string };
  "service.removed": { name: string };
  "file.added": { name: string };
  "deal.receipt_added": { name: string };
  "deal.won": { value: number; plan: string };
  "deal.lost": { reason: string };
  "payment.confirmed": { amount: number };
  "onboarding.completed": Record<string, never>;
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
  "service.added": (d) => `ضاف خدمة ${d.name}`,
  "service.removed": (d) => `شال خدمة ${d.name}`,
  "file.added": (d) => `رفع ملف ${d.name}`,
  "deal.receipt_added": (d) => `رفع إيصال الدفع: ${d.name}`,
  "deal.won": (d) => `كسب الصفقة: ${d.plan} بقيمة ${formatPounds(d.value)} ج.م`,
  "deal.lost": (d) => `قفل الصفقة خاسرة: ${d.reason}`,
  "payment.confirmed": (d) => `أكّد استلام ${formatPounds(d.amount)} ج.م`,
  "onboarding.completed": () => "خلّص التجهيز",
  "subscription.started": () => "الاشتراك بدأ والتاريخ اتقفل",
};

export function describeEvent(type: string, data: unknown): string {
  const sentence = sentences[type as EventType] as ((d: unknown) => string) | undefined;
  return sentence ? sentence(data) : type;
}
