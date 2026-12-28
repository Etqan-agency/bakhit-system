import type { Stage } from "@/lib/labels";

/** Where the customer went: a subscription that already started skips the wait in operations. */
export const completed = (stage: Stage) =>
  `التجهيز اكتمل، والعميل انتقل ${stage === "subscription" ? "للاشتراكات" : "للتشغيل"}`;
