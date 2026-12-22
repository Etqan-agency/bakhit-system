import { and, asc, eq, ne, sql } from "drizzle-orm";
import { daysSince, isExpired } from "@/lib/journey";
import { NEEDS, SLOT, type Slot, type Stage } from "@/lib/labels";
import { type Actor, can } from "@/lib/policy";
import { fits, shareOut } from "@/lib/share";
import { db } from "../db";
import { customerOwners, customers, issues, subscriptions } from "../db/schema";
import { customerScope, type Handover, handOut, unsolved } from "./customers";
import { crew, held, mateOf, notLost } from "./team";

type Free = { id: string; name: string; stage: Stage; waited: number };
const manages = (actor: Actor) => actor.level === "gm" || actor.level === "dept_manager";

/** Every role somebody has to take and nobody has, among the customers the actor sees. */
async function everyVacancy(actor: Actor): Promise<Map<Slot, Free[]>> {
  const term = db
    .select({ endsOn: subscriptions.endsOn, renewal: subscriptions.renewal })
    .from(subscriptions)
    .where(eq(subscriptions.customerId, customers.id))
    .orderBy(sql`${subscriptions.createdAt} desc`)
    .limit(1)
    .as("term");
  const rows = await db
    .select({
      id: customers.id,
      name: customers.name,
      stage: customers.stage,
      since: customers.stageSince,
      term: { endsOn: term.endsOn, renewal: term.renewal },
      broken: db.$count(issues, and(eq(issues.customerId, customers.id), unsolved)),
      // The wait for a specialist began with the issue, not with the stage.
      brokenSince: sql<
        string | null
      >`(select min(${issues.createdAt}) from ${issues} where ${issues.customerId} = ${customers.id} and ${unsolved})`,
      taken: sql<
        Slot[]
      >`array(select ${customerOwners.slot}::text from ${customerOwners} where ${customerOwners.customerId} = ${customers.id})`,
    })
    .from(customers)
    .leftJoinLateral(term, sql`true`)
    .where(and(await customerScope(actor), ne(customers.stage, "done"), notLost))
    .orderBy(asc(customers.stageSince), asc(customers.id));
  const free = new Map<Slot, Free[]>();
  for (const { id, name, stage, since, term, broken, brokenSince, taken } of rows) {
    for (const slot of [...NEEDS[stage], ...(broken ? (["technical"] as const) : [])]) {
      // BR-09: nobody can take an expired one in operations. It waits for the renewal, not for an owner.
      if (taken.includes(slot) || (slot === "operations" && isExpired(term))) continue;
      const waited = daysSince(slot === "technical" && brokenSince ? new Date(brokenSince) : since);
      free.set(slot, [...(free.get(slot) ?? []), { id, name, stage, waited }]);
    }
  }
  return free;
}
export type Vacancy = {
  slot: Slot;
  customers: Free[] /** by a manager handing it out, or by taking it */;
  by: "sharing" | "claiming";
};

/** What this person can do something about: a manager hands it out, an employee takes it. */
export async function vacancies(actor: Actor): Promise<Vacancy[]> {
  const team = manages(actor) ? await crew(actor) : [];
  const all = await everyVacancy(actor);
  return (Object.keys(SLOT) as Slot[]).flatMap((slot): Vacancy[] => {
    const found = all.get(slot);
    if (!found) return [];
    if (actor.level === "gm" || team.some((p) => fits(p, slot))) return [{ slot, customers: found, by: "sharing" }];
    return can(actor, "slot.claim", { slot }) ? [{ slot, customers: found, by: "claiming" }] : [];
  });
}

/** Whatever has no owner in one role, or everything one colleague holds */
export type Pile = { slot: Slot } | { userId: string };
/** BR-18: who should get what. Only a proposal: the manager may change every line before it happens. */
export async function proposeShares(actor: Actor, pile: Pile) {
  const team = await crew(actor);
  let items: { customerId: string; name: string; slot: Slot; from: string | null }[];
  let from: string | null = null;
  if ("userId" in pile) {
    const person = await mateOf(actor, pile.userId, "user.manage");
    from = person.id;
    items = (await held(db, person.id)).slots.map(({ id, name, slot }) => ({ customerId: id, name, slot, from }));
  } else {
    const found = (await vacancies(actor)).find((v) => v.slot === pile.slot && v.by === "sharing");
    items = (found?.customers ?? []).map(({ id, name }) => ({ customerId: id, name, slot: pile.slot, from }));
  }
  const people = team
    .filter((p) => p.id !== from)
    .map(({ id, name, functions, load, awayUntil }) => ({ id, name, functions, load, away: awayUntil !== null }));
  const to = shareOut(items, people);
  return { items: items.map((item, i) => ({ ...item, to: to[i] ?? null })), people };
}
export type Proposal = Awaited<ReturnType<typeof proposeShares>>;

/** What a colleague took in the meantime stays with them: `from` no longer matches. */
export const applyShares = (actor: Actor, list: (Handover & { slot: Slot; from: string | null })[]) =>
  handOut(actor, list);
