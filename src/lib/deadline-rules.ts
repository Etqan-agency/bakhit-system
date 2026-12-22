import { z } from "zod";
import { DEADLINE_KEYS, DEADLINES, type Deadline } from "./deadlines";

const each = <T>(of: (k: Deadline) => T) =>
  Object.fromEntries(DEADLINE_KEYS.map((k) => [k, of(k)])) as Record<Deadline, T>;
const limit = z.coerce
  .number("اكتب رقم.")
  .int("أيام كاملة بس.")
  .min(0, "الصفر أقل حاجة، ومعناه من غير حد.")
  .max(60, "60 يوم بالكتير.");

export const deadlineRules = z.object({
  /** in working days; 0 = nobody is told */
  days: z.object(each(() => limit)),
  /** 0 = Sunday. One working day has to be left, or no time would ever pass. */
  off: z.array(z.coerce.number().int().min(0).max(6)).max(6, "لازم يفضل يوم شغل واحد على الأقل."),
});
export type DeadlineRules = z.infer<typeof deadlineRules>;
/** Friday and Saturday off, until somebody says otherwise */
export const DEFAULT_RULES: DeadlineRules = { days: each((k) => DEADLINES[k].days), off: [5, 6] };

/** What is stored, with the defaults for whatever was added since */
export function readRules(stored: unknown): DeadlineRules {
  const saved = (stored ?? {}) as Partial<DeadlineRules>;
  const rules = deadlineRules.safeParse({
    days: { ...DEFAULT_RULES.days, ...saved.days },
    off: saved.off ?? DEFAULT_RULES.off,
  });
  return rules.success ? rules.data : DEFAULT_RULES;
}
