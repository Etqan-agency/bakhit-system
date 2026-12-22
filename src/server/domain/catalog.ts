import { randomUUID } from "node:crypto";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { CATALOG, type CatalogName } from "@/lib/catalog";
import type { Actor } from "@/lib/policy";
import { db, type Tx } from "../db";
import { lostReasons, plans, requirementTemplates, services, taskTemplates } from "../db/schema";
import { assertCan, DomainError } from "../errors";
import { recordEvent } from "../events/record";

const TABLES = { services, plans, tasks: taskTemplates, requirements: requirementTemplates, reasons: lostReasons };

export type Entry = {
  id: string;
  name: string;
  active: boolean;
  /** plans only; null for a one-time service */
  months?: number | null;
  /** requirements only */
  perBranch?: boolean;
};
export async function catalog(actor: Actor): Promise<Record<CatalogName, Entry[]>> {
  assertCan(actor, "settings.manage");
  const names = Object.keys(CATALOG) as CatalogName[];
  const lists = await Promise.all(
    names.map(async (name): Promise<[CatalogName, Entry[]]> => {
      const table = TABLES[name];
      return [name, await db.select().from(table).orderBy(asc(table.sort), asc(table.name))];
    }),
  );
  return Object.fromEntries(lists) as Record<CatalogName, Entry[]>;
}

const change = (actor: Actor, list: CatalogName, run: (tx: Tx) => Promise<string | null>) =>
  db.transaction(async (tx) => {
    assertCan(actor, "settings.manage");
    // One change to a list at a time, so the order and the "last one" are never decided on old rows.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`catalog:${list}`}))`);
    const what = await run(tx);
    if (what) await recordEvent(tx, { type: "settings.changed", actorId: actor.id, data: { what } });
  });
async function uniqueName(tx: Tx, list: CatalogName, name: string, except?: string) {
  const table = TABLES[list];
  const twin = await tx.$count(table, and(eq(table.name, name), except ? ne(table.id, except) : undefined));
  if (twin) throw new DomainError(`«${name}» موجودة في القايمة خلاص.`);
}
async function find(tx: Tx, list: CatalogName, id: string) {
  const table = TABLES[list];
  const [entry] = await tx
    .select({ id: table.id, name: table.name, active: table.active })
    .from(table)
    .where(eq(table.id, id));
  if (!entry) throw new DomainError("مش لاقيين ده في القايمة. حدّث الصفحة.");
  return entry;
}

export type NewEntry = { list: CatalogName; name: string; months: number | null; perBranch: boolean };
export const addEntry = (actor: Actor, { list, name, months, perBranch }: NewEntry) =>
  change(actor, list, async (tx) => {
    await uniqueName(tx, list, name);
    const [last] = await tx.select({ sort: sql`coalesce(max("sort"), 0) + 1`.mapWith(Number) }).from(TABLES[list]);
    const entry = { name, sort: last?.sort ?? 0 };
    // Codes are for the website and the code. What is added here is known by its name.
    if (list === "services") await tx.insert(services).values({ ...entry, key: randomUUID() });
    if (list === "plans") await tx.insert(plans).values({ ...entry, key: randomUUID(), months });
    if (list === "tasks") await tx.insert(taskTemplates).values(entry);
    if (list === "requirements") await tx.insert(requirementTemplates).values({ ...entry, perBranch });
    if (list === "reasons") await tx.insert(lostReasons).values(entry);
    return `ضاف «${name}» في ${CATALOG[list].title}`;
  });

/** Customers that already have it show the new name. Tasks and requirements keep the words they were created with. */
export const renameEntry = (actor: Actor, { list, id, name }: { list: CatalogName; id: string; name: string }) =>
  change(actor, list, async (tx) => {
    const entry = await find(tx, list, id);
    if (entry.name === name) return null;
    await uniqueName(tx, list, name, id);
    await tx.update(TABLES[list]).set({ name }).where(eq(TABLES[list].id, id));
    return `غيّر «${entry.name}» لـ «${name}» في ${CATALOG[list].title}`;
  });

/** Nothing is deleted: customers point to it. Switched off, it is no longer offered for anything new. */
export const switchEntry = (actor: Actor, { list, id, on }: { list: CatalogName; id: string; on: boolean }) =>
  change(actor, list, async (tx) => {
    const entry = await find(tx, list, id);
    if (entry.active === on) return null;
    const table = TABLES[list];
    if (!on && CATALOG[list].needed && !(await tx.$count(table, and(eq(table.active, true), ne(table.id, id)))))
      throw new DomainError("لازم يفضل واحد شغال على الأقل، وإلا الشغل هيقف.");
    await tx.update(table).set({ active: on }).where(eq(table.id, id));
    return `${on ? "شغّل" : "وقّف"} «${entry.name}» في ${CATALOG[list].title}`;
  });

export const moveEntry = (actor: Actor, { list, id, by }: { list: CatalogName; id: string; by: 1 | -1 }) =>
  change(actor, list, async (tx) => {
    const table = TABLES[list];
    const rows = await tx.select({ id: table.id }).from(table).orderBy(asc(table.sort), asc(table.name));
    const at = rows.findIndex((r) => r.id === id);
    const [moved] = rows.splice(at, at < 0 ? 0 : 1);
    if (!moved) return null;
    rows.splice(Math.max(0, at + by), 0, moved);
    for (const [sort, row] of rows.entries()) await tx.update(table).set({ sort }).where(eq(table.id, row.id));
    return null;
  });
