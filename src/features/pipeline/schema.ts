import { z } from "zod";
import { parsePounds } from "@/lib/money";

export const pounds = z.string().transform((text, ctx) => {
  const piasters = parsePounds(text);
  if (piasters !== null) return piasters;
  ctx.addIssue({ code: "custom", message: "المبلغ مش مكتوب صح. اكتبه أرقام بس، زي 12500." });
  return z.NEVER;
});
const day = z.iso.date("راجع التاريخ.");

export const termsSchema = z.object({
  planId: z.uuid("اختار الخطة."),
  value: pounds,
  paidOn: day,
  payments: z.array(z.object({ amount: pounds, dueOn: day })),
});
export const renewalSchema = termsSchema.extend({ endsOn: day });
export const wonSchema = termsSchema.extend({
  branchesCount: z.number("اكتب عدد الفروع.").int("اكتب عدد الفروع.").min(1, "فرع واحد على الأقل.").max(200),
});
