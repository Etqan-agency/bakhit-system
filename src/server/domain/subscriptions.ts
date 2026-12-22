import { addDays, addMonths } from "@/lib/dates";

/** BR-06: work or no work, the subscription starts this many days after payment. */
export const START_AFTER_DAYS = 14;

/** Calendar days in, calendar days out. `endsOn` is the last covered day. */
export function subscriptionDates(paidOn: string, months: number) {
  const startsOn = addDays(paidOn, START_AFTER_DAYS);
  return { startsOn, endsOn: addDays(addMonths(startsOn, months), -1) };
}
