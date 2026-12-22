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

export type Level = keyof typeof LEVEL;
export type JobFunction = keyof typeof FUNCTION;
export type Stage = keyof typeof STAGE;
