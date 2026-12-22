/** BR-06: work or no work, the subscription starts this many days after payment. */
export const START_AFTER_DAYS = 14;

const toDay = (d: Date) => d.toISOString().slice(0, 10);

/** Calendar days in, calendar days out. `endsOn` is the last covered day. */
export function subscriptionDates(paidOn: string, months: number) {
  const start = new Date(`${paidOn}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() + START_AFTER_DAYS);
  const end = new Date(start);
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + months);
  const lastOfMonth = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
  // 31 January + 1 month is 28 February, not 3 March.
  end.setUTCDate(Math.min(start.getUTCDate(), lastOfMonth));
  end.setUTCDate(end.getUTCDate() - 1);
  return { startsOn: toDay(start), endsOn: toDay(end) };
}
