/** Every enum value the user can see, in one place. */
export const LEVEL = {
  gm: "المدير العام",
  dept_manager: "مدير قسم",
  dept_viewer: "مشاهد القسم",
  employee: "موظف",
} as const;

export const FUNCTION = {
  sales: "المبيعات",
  onboarding: "التجهيز",
  account_mgmt: "إدارة الحسابات",
  operations: "التشغيل",
  technical: "أخصائي تقني",
  management: "الإدارة",
  collections: "التحصيل",
} as const;

export const STAGE = {
  sales: "المبيعات",
  onboarding: "التجهيز",
  operations: "التشغيل",
  subscription: "الاشتراكات",
  one_time: "خدمة لمرة واحدة",
  done: "تم الانتهاء",
} as const;

export const SLOT = {
  sales: "مسؤول المبيعات",
  onboarding: "مسؤول التجهيز",
  account_manager: "مدير الحساب",
  operations: "مسؤول التشغيل",
  technical: "الأخصائي التقني",
} as const;

export const SOURCE = {
  website: "الموقع",
  referral: "ترشيح",
  social: "سوشيال ميديا",
  ads: "إعلانات",
  other: "مصدر تاني",
} as const;

export const ACTIVITY = {
  call: "اتصال",
  meeting: "اجتماع",
  offer_sent: "عرض اتبعت",
  management_review: "مراجعة الإدارة",
  awaiting_signature: "مستنيين التوقيع",
  awaiting_payment: "مستنيين الدفع",
  follow_up: "متابعة",
  note: "ملاحظة",
} as const;

export type Level = keyof typeof LEVEL;
export type JobFunction = keyof typeof FUNCTION;
export type Stage = keyof typeof STAGE;
export type Slot = keyof typeof SLOT;
export type Source = keyof typeof SOURCE;
export type ActivityType = keyof typeof ACTIVITY;

/** Whoever holds this slot is the one responsible while the customer is in that stage. */
export const RESPONSIBLE: Record<Stage, Slot | null> = {
  sales: "sales",
  onboarding: "onboarding",
  operations: "operations",
  subscription: "account_manager",
  one_time: "operations",
  done: null,
};
