import type { z } from "zod";

const VAGUE = "راجع البيانات.";

/** For the limits that have no words of their own, so nobody reads "Too big: expected string to have <=200 characters". */
export const inArabic: z.core.$ZodErrorMap = (issue) =>
  issue.code === "too_big" && issue.origin === "string" ? `الكلام طويل زيادة. أقصى حاجة ${issue.maximum} حرف.` : VAGUE;

/** What to tell the person. A union only says that nothing fitted; the reason is in one of its choices. */
export function problemOf([first]: z.core.$ZodIssue[]): string {
  if (first?.code !== "invalid_union") return first?.message ?? VAGUE;
  return first.errors.map(problemOf).find((reason) => reason !== VAGUE) ?? VAGUE;
}
