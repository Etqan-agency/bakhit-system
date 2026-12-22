import type { JobFunction, Slot } from "./labels";
import { SLOT_FUNCTIONS } from "./policy";

export type Candidate = {
  id: string;
  name: string;
  functions: JobFunction[];
  /** customers in work, open tasks and open issues together */
  load: number;
  /** on leave today */
  away: boolean;
};
export type Share = { customerId: string; slot: Slot };

export const fits = (person: { functions: JobFunction[] }, slot: Slot) =>
  SLOT_FUNCTIONS[slot].some((f) => person.functions.includes(f));

/**
 * BR-18: each one goes to whoever carries the least at that moment, and nobody on leave gets any. Counts what it
 * hands out as it goes, so ten customers do not all land on one person. null: nobody can take it.
 */
export function shareOut(items: Share[], people: Candidate[]): (string | null)[] {
  const load = new Map(people.map((p) => [p.id, p.load]));
  const carries = (p: Candidate) => load.get(p.id) ?? 0;
  return items.map(({ slot }) => {
    const [least] = people
      .filter((p) => !p.away && fits(p, slot))
      .sort((a, b) => carries(a) - carries(b) || a.name.localeCompare(b.name, "ar"));
    if (!least) return null;
    load.set(least.id, carries(least) + 1);
    return least.id;
  });
}
