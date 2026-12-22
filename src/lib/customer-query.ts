import { z } from "zod";
import { STAGE, type Stage } from "./labels";

/** The customers list is described entirely by its URL: the page, saved views and the Excel export all read this. */
export const QUICK = {
  sales: [
    ["fresh", "لسه جديد"],
    ["due", "محتاج متابعة"],
    ["lost", "خسرناه"],
  ],
  onboarding: [
    ["pickup", "مستني استلام"],
    ["waiting", "مستنيين العميل"],
  ],
  operations: [["late", "مهام متأخرة"]],
  subscription: [
    ["ending", "بيخلص خلال 30 يوم"],
    ["ended", "خلص وما اتجددش"],
  ],
  one_time: [["late", "مهام متأخرة"]],
  done: [],
} as const satisfies Record<Stage, readonly (readonly [string, string])[]>;
export type Quick = (typeof QUICK)[Stage][number][0];

export const PERIOD = { "30": "آخر 30 يوم", "90": "آخر 3 شهور", "365": "آخر سنة" } as const;
export const PAGE_SIZE = 50;

const keys = <K extends string>(of: Record<K, unknown>) => Object.keys(of) as [K, ...K[]];
const flag = z.literal("1").optional().catch(undefined);
const schema = z.object({
  stage: z.enum(keys(STAGE)).optional().catch(undefined),
  is: z.string().optional().catch(undefined),
  q: z.string().trim().max(100).optional().catch(undefined),
  owner: z.uuid().optional().catch(undefined),
  service: z.uuid().optional().catch(undefined),
  period: z.enum(keys(PERIOD)).optional().catch(undefined),
  web: flag,
  unowned: flag,
  sort: z.enum(["value", "date", "ends"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).default(1).catch(1),
});
export type CustomerQuery = Omit<z.output<typeof schema>, "is"> & { is?: Quick };

/** Never throws: anything unknown in the address is simply ignored. */
export function parseCustomerQuery(params: Record<string, string | string[] | undefined>): CustomerQuery {
  const { is, ...query } = schema.parse(params);
  const quick = query.stage && QUICK[query.stage].find(([key]) => key === is)?.[0];
  return { ...query, is: quick };
}

/** `?…` or an empty string. Changing any filter goes back to the first page. */
export function customerSearch(query: CustomerQuery, change: Partial<CustomerQuery> = {}): string {
  const next = { ...query, page: 1, ...change };
  if ("stage" in change && !("is" in change)) next.is = undefined;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(next)) {
    if (value && !(key === "page" && value === 1)) params.set(key, String(value));
  }
  const text = params.toString();
  return text && `?${text}`;
}
