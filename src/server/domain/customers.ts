import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  gte,
  ilike,
  inArray,
  isNull,
  like,
  notExists,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { latinDigits, normalizeArabic } from "@/lib/arabic";
import { type CustomerQuery, PAGE_SIZE, type Quick } from "@/lib/customer-query";
import { cairoDay } from "@/lib/dates";
import { FOLLOW_UP_AFTER_DAYS } from "@/lib/journey";
import { type JobFunction, RESPONSIBLE, type Slot, type Source, type Stage } from "@/lib/labels";
import { type Action, type Actor, CARETAKERS, type CustomerRef, can, SLOT_FUNCTIONS } from "@/lib/policy";
import { type Db, db, type Tx } from "../db";
import {
  contacts,
  customerOwners,
  customerServices,
  customers,
  deals,
  departments,
  onboardings,
  services,
  subscriptions,
  tasks,
  userFunctions,
  users,
} from "../db/schema";
import { assertCan, DomainError } from "../errors";
import { recordEvent } from "../events/record";

export const DEPARTMENT_OF_STAGE: Record<Stage, string | null> = {
  sales: "sales",
  onboarding: "relationship",
  operations: "operations",
  subscription: "relationship",
  one_time: "operations",
  done: null,
};

/** The SQL twin of `customer.read` in lib/policy.ts. tests/scope.test.ts holds them together. */
export async function customerScope(actor: Actor): Promise<SQL | undefined> {
  if (actor.level === "gm") return undefined;
  const ownedBy = (condition: SQL) =>
    exists(
      db
        .select({ one: sql`1` })
        .from(customerOwners)
        .innerJoin(users, eq(users.id, customerOwners.userId))
        .where(and(eq(customerOwners.customerId, customers.id), condition)),
    );
  const mine = ownedBy(eq(customerOwners.userId, actor.id));
  const free = (Object.keys(RESPONSIBLE) as Stage[]).flatMap((stage) => {
    const slot = RESPONSIBLE[stage];
    if (!slot || !can(actor, "slot.claim", { slot })) return [];
    const holder = db
      .select({ one: sql`1` })
      .from(customerOwners)
      .where(and(eq(customerOwners.customerId, customers.id), eq(customerOwners.slot, slot)));
    return [and(eq(customers.stage, stage), notExists(holder))];
  });
  if (actor.level === "employee" || !actor.departmentId) return or(mine, ...free);
  const [department] = await db.select().from(departments).where(eq(departments.id, actor.departmentId));
  const stages = (Object.keys(DEPARTMENT_OF_STAGE) as Stage[]).filter(
    (s) => DEPARTMENT_OF_STAGE[s] === department?.key,
  );
  return or(
    mine,
    ownedBy(eq(users.departmentId, actor.departmentId)),
    ...stages.map((s) => eq(customers.stage, s)),
    ...free,
  );
}

type Owner = { id: string; slot: Slot; departmentId: string | null };
/** The view of a customer that lib/policy.ts decides on */
async function customerRef(conn: Db, stage: Stage, owners: Owner[]): Promise<CustomerRef> {
  const key = DEPARTMENT_OF_STAGE[stage];
  const [department] = key ? await conn.select().from(departments).where(eq(departments.key, key)) : [];
  const departmentIds = [...owners.map((o) => o.departmentId), department?.id].filter((id) => typeof id === "string");
  const needed = RESPONSIBLE[stage];
  return {
    ownerIds: owners.map((o) => o.id),
    departmentIds,
    vacant: owners.some((o) => o.slot === needed) ? null : needed,
    caretakerIds: owners.filter((o) => CARETAKERS.includes(o.slot)).map((o) => o.id),
  };
}

/** Runs a change on one customer: locks it, checks the permission, and keeps change and history together. */
export async function changeCustomer<T>(
  actor: Actor,
  customerId: string,
  permission: Extract<Action, "customer.read" | "customer.update" | "customer.assign" | "onboarding.manage">,
  run: (tx: Tx, customer: typeof customers.$inferSelect) => Promise<T>,
  conn: Db = db,
): Promise<T> {
  return conn.transaction(async (tx) => {
    const [customer] = await tx.select().from(customers).where(eq(customers.id, customerId)).for("update");
    const owners = await tx
      .select({ id: users.id, slot: customerOwners.slot, departmentId: users.departmentId })
      .from(customerOwners)
      .innerJoin(users, eq(users.id, customerOwners.userId))
      .where(eq(customerOwners.customerId, customerId));
    const ref = customer && (await customerRef(tx, customer.stage, owners));
    // The same answer for "does not exist" and "not yours", so ids cannot be probed.
    if (!ref || !can(actor, "customer.read", ref)) throw new DomainError("العميل ده مش موجود عندك.");
    assertCan(actor, permission, ref);
    return run(tx, customer);
  });
}

/** A customer's latest deal is the live one. */
export async function currentDeal(tx: Tx, customerId: string) {
  const [deal] = await tx
    .select()
    .from(deals)
    .where(eq(deals.customerId, customerId))
    .orderBy(desc(deals.createdAt))
    .limit(1);
  return deal;
}

/** What the actor could do with a customer they can already see. For showing and hiding buttons. */
export async function customerAbilities(actor: Actor, stage: Stage, owners: Owner[]) {
  const ref = await customerRef(db, stage, owners);
  return {
    update: can(actor, "customer.update", ref),
    assign: can(actor, "customer.assign", ref),
    onboarding: can(actor, "onboarding.manage", ref),
  };
}

const deal = db
  .select({
    column: deals.column,
    value: deals.value,
    planId: deals.planId,
    lastContactAt: deals.lastContactAt,
    needsFollowUp: deals.needsFollowUp,
    date: sql<Date>`coalesce(${deals.closedAt}, ${deals.createdAt})`.mapWith(deals.createdAt).as("deal_date"),
  })
  .from(deals)
  .where(eq(deals.customerId, customers.id))
  .orderBy(desc(deals.createdAt))
  .limit(1)
  .as("deal");
const subscription = db
  .select({ endsOn: subscriptions.endsOn, renewal: subscriptions.renewal })
  .from(subscriptions)
  .where(eq(subscriptions.customerId, customers.id))
  .orderBy(desc(subscriptions.createdAt))
  .limit(1)
  .as("subscription");

const responsibleSlot = sql.join(
  [
    sql`case ${customers.stage}`,
    ...Object.entries(RESPONSIBLE).map(
      ([stage, slot]) => sql`when ${sql.raw(`'${stage}'`)} then ${sql.raw(slot ? `'${slot}'` : "null")}`,
    ),
    sql`end`,
  ],
  sql` `,
);
const isResponsible = and(
  eq(customerOwners.customerId, customers.id),
  sql`${customerOwners.slot}::text = ${responsibleSlot}`,
);
const unowned = and(isNull(customerOwners.userId), sql`${customers.stage} <> 'done'`) as SQL;

const today = () => sql`${cairoDay()}::date`;
const hasLateTask = () =>
  exists(
    db
      .select({ one: sql`1` })
      .from(tasks)
      .where(and(eq(tasks.customerId, customers.id), isNull(tasks.doneAt), sql`${tasks.dueOn} < ${today()}`)),
  );
const onboardingIs = (column: "awaiting_pickup" | "awaiting_customer") =>
  exists(
    db
      .select({ one: sql`1` })
      .from(onboardings)
      .where(and(eq(onboardings.customerId, customers.id), eq(onboardings.column, column))),
  );
const quick: Record<Quick, () => SQL> = {
  fresh: () => eq(deal.column, "new"),
  due: () =>
    sql`(${deal.column} = 'follow_up' and (${deal.needsFollowUp} or (coalesce(${deal.lastContactAt}, ${customers.createdAt}) at time zone 'Africa/Cairo')::date < ${today()} - ${sql.raw(String(FOLLOW_UP_AFTER_DAYS))}))`,
  lost: () => eq(deal.column, "lost"),
  pickup: () => onboardingIs("awaiting_pickup"),
  waiting: () => onboardingIs("awaiting_customer"),
  late: hasLateTask,
  ending: () => sql`${subscription.endsOn} between ${today()} and ${today()} + 30`,
  ended: () => sql`(${subscription.endsOn} < ${today()} and ${subscription.renewal} <> 'renewed')`,
};
/** The one thing worth a warning on each stage tab, besides having nobody responsible */
export const ALERT: Partial<Record<Stage, Quick>> = {
  sales: "due",
  operations: "late",
  one_time: "late",
  subscription: "ended",
};

/** By name in any spelling, or by any part of a phone number. */
function matches(text: string): SQL | undefined {
  const escaped = normalizeArabic(text).replace(/[\\%_]/g, "\\$&");
  if (!escaped) return undefined;
  const digits = latinDigits(text)
    .replace(/\D/g, "")
    .replace(/^(?:0020|20|0)/, "");
  const byPhone =
    digits.length >= 3 && !/\p{L}/u.test(text)
      ? exists(
          db
            .select({ one: sql`1` })
            .from(contacts)
            .where(and(eq(contacts.customerId, customers.id), like(contacts.phone, `%${digits}%`))),
        )
      : undefined;
  return or(ilike(customers.nameSearch, `%${escaped}%`), byPhone);
}

function filters(query: CustomerQuery): SQL | undefined {
  return and(
    query.q ? matches(query.q) : undefined,
    query.owner
      ? inArray(
          customers.id,
          db
            .select({ id: customerOwners.customerId })
            .from(customerOwners)
            .where(eq(customerOwners.userId, query.owner)),
        )
      : undefined,
    query.service
      ? inArray(
          customers.id,
          db
            .select({ id: customerServices.customerId })
            .from(customerServices)
            .where(eq(customerServices.serviceId, query.service)),
        )
      : undefined,
    query.period ? gte(deal.date, new Date(Date.now() - Number(query.period) * 86_400_000)) : undefined,
    query.web ? eq(customers.source, "website") : undefined,
    query.unowned ? unowned : undefined,
  );
}

const order = {
  value: [sql`${deal.value} desc nulls last`],
  date: [sql`${deal.date} desc nulls last`],
  ends: [sql`${subscription.endsOn} asc nulls last`],
};

/** `ids` narrows to chosen rows and `limit: null` takes everything: both are for the export. */
export async function listCustomers(
  actor: Actor,
  query: CustomerQuery,
  { ids, limit = PAGE_SIZE }: { ids?: string[]; limit?: number | null } = {},
) {
  const where = and(
    await customerScope(actor),
    filters(query),
    query.stage && eq(customers.stage, query.stage),
    query.is && quick[query.is](),
    ids && inArray(customers.id, ids),
  );
  const rows = db
    .select({
      id: customers.id,
      name: customers.name,
      stage: customers.stage,
      source: customers.source,
      stageSince: customers.stageSince,
      services: sql<
        string[]
      >`array(select ${services.name} from ${customerServices} join ${services} on ${services.id} = ${customerServices.serviceId} where ${customerServices.customerId} = ${customers.id} order by ${services.sort})`,
      owner: { id: users.id, name: users.name },
      deal: { column: deal.column, value: deal.value, date: deal.date },
      endsOn: subscription.endsOn,
    })
    .from(customers)
    .leftJoinLateral(deal, sql`true`)
    .leftJoinLateral(subscription, sql`true`)
    .leftJoin(customerOwners, isResponsible)
    .leftJoin(users, eq(users.id, customerOwners.userId))
    .where(where)
    .orderBy(...(query.sort ? order[query.sort] : []), desc(customers.createdAt), asc(customers.id));
  return limit === null ? rows : rows.limit(limit).offset((query.page - 1) * limit);
}
export type CustomerRow = Awaited<ReturnType<typeof listCustomers>>[number];

const money = (condition?: SQL) =>
  sql`coalesce(sum(${deal.value})${condition ? sql` filter (where ${condition})` : sql``}, 0)`.mapWith(Number);
const howMany = (condition: SQL) => sql`count(*) filter (where ${condition})`.mapWith(Number);

/** Totals for the figures and the stage tabs. They follow every filter except the stage itself. */
export async function summariseCustomers(actor: Actor, query: CustomerQuery) {
  const alert = or(
    ...Object.entries(ALERT).map(([stage, key]) => and(eq(customers.stage, stage as Stage), quick[key]())),
  );
  const groups = await db
    .select({
      stage: customers.stage,
      total: count(),
      matching: query.is ? howMany(quick[query.is]()) : count(),
      value: money(),
      unowned: howMany(unowned),
      alerts: howMany(alert as SQL),
      won: howMany(eq(deal.column, "won")),
      wonValue: money(eq(deal.column, "won")),
      lost: howMany(eq(deal.column, "lost")),
      lostValue: money(eq(deal.column, "lost")),
      open: howMany(inArray(deal.column, ["new", "follow_up"])),
      openValue: money(inArray(deal.column, ["new", "follow_up"])),
    })
    .from(customers)
    .leftJoinLateral(deal, sql`true`)
    .leftJoinLateral(subscription, sql`true`)
    .leftJoin(customerOwners, isResponsible)
    .where(and(await customerScope(actor), filters(query)))
    .groupBy(customers.stage);
  const sum = (key: Exclude<keyof (typeof groups)[number], "stage">, of = groups) => of.reduce((n, g) => n + g[key], 0);
  const closed = sum("won") + sum("lost");
  return {
    stages: Object.fromEntries(groups.map((g) => [g.stage, g])) as Partial<Record<Stage, (typeof groups)[number]>>,
    all: { total: sum("total"), value: sum("value"), unowned: sum("unowned"), alerts: 0 },
    matching: sum("matching", query.stage ? groups.filter((g) => g.stage === query.stage) : groups),
    won: { count: sum("won"), value: sum("wonValue") },
    lost: { count: sum("lost"), value: sum("lostValue") },
    open: { count: sum("open"), value: sum("openValue") },
    winRate: closed ? Math.round((sum("won") / closed) * 100) : null,
  };
}

/** For Ctrl+K */
export async function searchCustomers(actor: Actor, text: string) {
  const condition = matches(text);
  if (!condition) return [];
  return db
    .select({
      id: customers.id,
      name: customers.name,
      stage: customers.stage,
      phone: contacts.phone,
    })
    .from(customers)
    .leftJoin(contacts, and(eq(contacts.customerId, customers.id), contacts.isPrimary))
    .where(and(await customerScope(actor), condition))
    .orderBy(asc(customers.name))
    .limit(8);
}

export const listServices = () =>
  db
    .select({ id: services.id, name: services.name })
    .from(services)
    .where(eq(services.active, true))
    .orderBy(asc(services.sort));

/** Active colleagues the actor may hand customers to: their own department, or everyone for the general manager. */
export async function listAssignees(actor: Actor): Promise<{ id: string; name: string; functions: JobFunction[] }[]> {
  if (actor.level === "employee") return [];
  return db
    .select({
      id: users.id,
      name: users.name,
      functions: sql<
        JobFunction[]
      >`array(select ${userFunctions.function}::text from ${userFunctions} where ${userFunctions.userId} = ${users.id})`,
    })
    .from(users)
    .where(
      and(
        eq(users.status, "active"),
        actor.level === "gm" ? undefined : eq(users.departmentId, actor.departmentId ?? actor.id),
      ),
    )
    .leftJoin(departments, eq(departments.id, users.departmentId))
    .orderBy(asc(users.name));
}

async function assignee(tx: Tx, actor: Actor, userId: string, slot: Slot) {
  const [person] = await tx.select().from(users).where(eq(users.id, userId));
  const functions = await tx.select().from(userFunctions).where(eq(userFunctions.userId, userId));
  if (person?.status !== "active") throw new DomainError("الموظف ده مش مفعّل.");
  if (!functions.some((f) => SLOT_FUNCTIONS[slot].includes(f.function))) {
    throw new DomainError(`${person.name} مش من وظايفه الدور ده.`);
  }
  // BR-10: moving work into another department is that department's decision.
  if (actor.level !== "gm" && person.departmentId !== actor.departmentId) {
    throw new DomainError("تقدر تسند لموظفين قسمك بس.");
  }
  return person;
}

/** Taking a customer in onboarding is what starts the work there. */
async function startOnboarding(tx: Tx, customerId: string, slot: Slot) {
  if (slot !== "onboarding") return;
  await tx
    .update(onboardings)
    .set({ column: "in_progress" })
    .where(and(eq(onboardings.customerId, customerId), eq(onboardings.column, "awaiting_pickup")));
}

/** BR-10: a decision by a manager. Without a slot it fills whichever one the current stage needs. All or nothing. */
export async function assignCustomers(actor: Actor, input: { customerIds: string[]; userId: string; slot?: Slot }) {
  await db.transaction(async (all) => {
    // A fixed order, so two managers assigning overlapping lists cannot deadlock.
    for (const customerId of [...new Set(input.customerIds)].sort()) {
      const assign = async (tx: Tx, customer: typeof customers.$inferSelect) => {
        const slot = input.slot ?? RESPONSIBLE[customer.stage];
        if (!slot) throw new DomainError(`${customer.name}: الشغل معاه خلص، مش محتاج مسؤول.`);
        const person = await assignee(tx, actor, input.userId, slot);
        const [before] = await tx
          .select()
          .from(customerOwners)
          .where(and(eq(customerOwners.customerId, customerId), eq(customerOwners.slot, slot)));
        if (before?.userId === person.id) return;
        const owner = { userId: person.id, assignedBy: actor.id, assignedAt: new Date() };
        await tx
          .insert(customerOwners)
          .values({ customerId, slot, ...owner })
          .onConflictDoUpdate({ target: [customerOwners.customerId, customerOwners.slot], set: owner });
        await startOnboarding(tx, customerId, slot);
        const data = { slot, userId: person.id, name: person.name };
        await recordEvent(tx, { type: "customer.assigned", actorId: actor.id, customerId, data });
      };
      await changeCustomer(actor, customerId, "customer.assign", assign, all);
    }
  });
}

/** BR-05: the first to claim wins; the database decides, not the order of clicks. */
export async function claimSlot(actor: Actor, { customerId, slot }: { customerId: string; slot: Slot }) {
  assertCan(actor, "slot.claim", { slot });
  const taken = "زميلك سبقك واستلمه.";
  const isTaken = () =>
    db.$count(customerOwners, and(eq(customerOwners.customerId, customerId), eq(customerOwners.slot, slot)));
  const claim = changeCustomer(actor, customerId, "customer.read", async (tx) => {
    const claimed = await tx
      .insert(customerOwners)
      .values({ customerId, slot, userId: actor.id, assignedBy: actor.id })
      .onConflictDoNothing()
      .returning();
    if (!claimed.length) throw new DomainError(taken);
    await startOnboarding(tx, customerId, slot);
    await recordEvent(tx, { type: "customer.claimed", actorId: actor.id, customerId, data: { slot } });
  });
  // Once a colleague took it the actor may not see it any more, but deserves the real reason.
  await claim.catch(async (error) => {
    throw (await isTaken()) ? new DomainError(taken) : error;
  });
}

export type NewCustomer = {
  name: string;
  source: Source;
  contactName: string;
  phone: string;
  serviceIds: string[];
  ownerId?: string;
  /** The person has seen that this number belongs to another customer and wants to go on */
  samePhone?: boolean;
};

export async function createCustomer(actor: Actor, input: NewCustomer) {
  assertCan(actor, "customer.create");
  if (!input.samePhone) {
    const [twin] = await db
      .select({ name: customers.name })
      .from(contacts)
      .innerJoin(customers, eq(customers.id, contacts.customerId))
      .where(eq(contacts.phone, input.phone))
      .limit(1);
    if (twin) return { id: null, twin: twin.name };
  }
  const id = await db.transaction(async (tx) => {
    const [customer] = await tx
      .insert(customers)
      .values({ name: input.name, source: input.source, createdBy: actor.id })
      .returning();
    if (!customer) throw new Error("Insert returned nothing.");
    const customerId = customer.id;
    await tx.insert(contacts).values({ customerId, name: input.contactName, phone: input.phone, isPrimary: true });
    if (input.serviceIds.length) {
      await tx.insert(customerServices).values(input.serviceIds.map((serviceId) => ({ customerId, serviceId })));
    }
    await tx.insert(deals).values({ customerId });
    await recordEvent(tx, { type: "customer.created", actorId: actor.id, customerId, data: { source: input.source } });
    // Employees keep what they bring in. A manager may leave it for later.
    const ownerId = actor.level === "employee" ? actor.id : input.ownerId;
    if (ownerId) {
      const person = await assignee(tx, actor, ownerId, "sales");
      await tx.insert(customerOwners).values({ customerId, slot: "sales", userId: person.id, assignedBy: actor.id });
      await recordEvent(tx, {
        actorId: actor.id,
        customerId,
        ...(person.id === actor.id
          ? { type: "customer.claimed", data: { slot: "sales" } }
          : { type: "customer.assigned", data: { slot: "sales", userId: person.id, name: person.name } }),
      });
    }
    return customerId;
  });
  return { id, twin: null };
}
