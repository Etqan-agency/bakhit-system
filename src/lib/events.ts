import { formatPounds } from "./money";

/** Every kind of entry in the Full Story and what it carries. Add here first, then record it. */
export type EventData = {
  "user.approved": { userId: string; name: string };
  "user.rejected": { userId: string; name: string };
  "user.joined_by_invitation": { userId: string; name: string };
  "customer.created": { source: string };
  "customer.assigned": { slot: string; userId: string; name: string };
  "customer.claimed": { slot: string };
  "deal.won": { value: number; plan: string };
  "deal.lost": { reason: string };
  "payment.confirmed": { amount: number };
  "onboarding.completed": Record<string, never>;
  "subscription.started": { startsOn: string; endsOn: string };
};
export type EventType = keyof EventData;

const SLOT: Record<string, string> = {
  sales: "مسؤول المبيعات",
  onboarding: "مسؤول التجهيز",
  account_manager: "مدير الحساب",
  operations: "مسؤول التشغيل",
  technical: "الأخصائي التقني",
};

const sentences: { [K in EventType]: (d: EventData[K]) => string } = {
  "user.approved": (d) => `فعّل حساب ${d.name}`,
  "user.rejected": (d) => `رفض طلب انضمام ${d.name}`,
  "user.joined_by_invitation": () => "انضم للفريق بدعوة",
  "customer.created": (d) => (d.source === "website" ? "عميل جديد وصل من الموقع" : "ضاف العميل"),
  "customer.assigned": (d) => `خلّى ${d.name} ${SLOT[d.slot] ?? d.slot}`,
  "customer.claimed": (d) => `استلم العميل: ${SLOT[d.slot] ?? d.slot}`,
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
