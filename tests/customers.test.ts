import { rm } from "node:fs/promises";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { parseCustomerQuery } from "@/lib/customer-query";
import type { Actor } from "@/lib/policy";
import { db, pool } from "@/server/db";
import { contacts, customerOwners, customers, deals, events, files, notifications, rooms } from "@/server/db/schema";
import {
  customerFile,
  customerFiles,
  customerStory,
  logUpdate,
  removeContact,
  saveBranch,
  saveContact,
  toggleService,
} from "@/server/domain/customer-file";
import {
  assignCustomers,
  claimSlot,
  createCustomer,
  listAssignees,
  listCustomers,
  listServices,
  searchCustomers,
  summariseCustomers,
} from "@/server/domain/customers";
import { addFile, findFile } from "@/server/domain/files";
import { addNote, answerNote, needsYou } from "@/server/domain/needs";
import { env } from "@/server/env";
import { actorFor } from "./actor";

let gm: Actor;
let manager: Actor;
let seller: Actor;
let other: Actor;
let viewer: Actor;
let operator: Actor;
beforeAll(async () => {
  [gm, manager, seller, other, viewer, operator] = (await Promise.all(
    ["gm", "sales.manager", "sales", "sales2", "viewer", "operations"].map(actorFor),
  )) as [Actor, Actor, Actor, Actor, Actor, Actor];
});
afterAll(async () => {
  await pool.end();
  await rm(env.STORAGE_DIR, { recursive: true, force: true });
});

const ask = (params: Record<string, string> = {}) => parseCustomerQuery(params);
let n = 0;
const add = async (actor: Actor, over: Partial<Parameters<typeof createCustomer>[1]> = {}) => {
  const phone = `+20100000${String(++n).padStart(4, "0")}`;
  const { id } = await createCustomer(actor, {
    name: `عميل اختبار ${n}`,
    source: "ads",
    contactName: "منى",
    phone,
    serviceIds: [],
    ...over,
  });
  return id as string;
};
const ownerOf = async (customerId: string, slot: "sales" | "operations" = "sales") =>
  (
    await db.query.customerOwners.findFirst({
      where: and(eq(customerOwners.customerId, customerId), eq(customerOwners.slot, slot)),
    })
  )?.userId;

describe("the list", () => {
  test("every stage tab and quick filter lists exactly as many as it promises", async () => {
    for (const actor of [gm, manager, operator]) {
      const { stages, all } = await summariseCustomers(actor, ask());
      expect((await listCustomers(actor, ask(), { limit: null })).length).toBe(all.total);
      for (const [stage, totals] of Object.entries(stages)) {
        const rows = await listCustomers(actor, ask({ stage }), { limit: null });
        expect(rows.length).toBe(totals.total);
        expect(rows.reduce((sum, r) => sum + (r.deal?.value ?? 0), 0)).toBe(totals.value);
        expect((await listCustomers(actor, ask({ stage, unowned: "1" }), { limit: null })).length).toBe(totals.unowned);
      }
    }
    for (const [stage, is] of [
      ["sales", "fresh"],
      ["sales", "due"],
      ["sales", "lost"],
      ["onboarding", "pickup"],
      ["onboarding", "waiting"],
      ["operations", "late"],
      ["subscription", "ending"],
      ["subscription", "ended"],
    ] as const) {
      const query = ask({ stage, is });
      expect((await listCustomers(gm, query, { limit: null })).length, is).toBe(
        (await summariseCustomers(gm, query)).matching,
      );
    }
  });
  test("no filter reveals a customer outside the actor's scope", async () => {
    const allowed = new Set((await listCustomers(seller, ask(), { limit: null })).map((r) => r.id));
    const queries: Record<string, string>[] = [
      { owner: other.id },
      { web: "1" },
      { unowned: "1" },
      { stage: "sales", is: "lost" },
      { q: "ا" },
      { period: "365" },
    ];
    for (const q of queries)
      for (const r of await listCustomers(seller, ask(q), { limit: null })) expect(allowed.has(r.id)).toBe(true);
    const foreign = (await listCustomers(gm, ask(), { limit: null })).find((r) => !allowed.has(r.id));
    expect(await listCustomers(seller, ask(), { ids: [foreign?.id as string], limit: null })).toEqual([]);
  });
  test("dates and owners come back as real values", async () => {
    const [row] = await listCustomers(gm, ask({ stage: "subscription", sort: "ends" }));
    expect(row?.deal?.date).toBeInstanceOf(Date);
    expect(row?.endsOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(row?.owner?.name).toBeTruthy();
    expect(row?.services.length).toBeGreaterThan(0);
  });
  test("nonsense in the address is ignored", () => {
    expect(ask({ stage: "x", is: "ended", owner: "1' or 1=1", page: "-4", sort: "drop" })).toMatchObject({
      page: 1,
      stage: undefined,
      is: undefined,
      owner: undefined,
      sort: undefined,
    });
    expect(ask({ stage: "sales", is: "ended" }).is).toBeUndefined();
  });
});

describe("search", () => {
  test("finds a name in any spelling and a phone in any form", async () => {
    const id = await add(gm, { name: "مؤسسة أُسامة للأدوات", phone: "+201234567890" });
    for (const text of ["اسامه", "أسامة للادوات", "01234567890", "٠١٢٣ ٤٥٦ ٧٨٩٠", "+20 123 456", "567890"]) {
      expect(
        (await searchCustomers(gm, text)).map((c) => c.id),
        text,
      ).toContain(id);
    }
    expect(await searchCustomers(seller, "اسامه")).toEqual([]);
  });
  test("wildcards are only characters", async () => {
    expect(await searchCustomers(gm, "%")).toEqual([]);
    expect(await searchCustomers(gm, "__")).toEqual([]);
    expect(await searchCustomers(gm, "  ")).toEqual([]);
  });
});

describe("adding a customer", () => {
  test("an employee keeps what they bring in, whatever they send", async () => {
    const id = await add(seller, { ownerId: other.id });
    expect(await ownerOf(id)).toBe(seller.id);
    expect(await customerFile(seller, id)).toMatchObject({ stage: "sales", deal: { column: "new" } });
  });
  test("only sales and the general manager add customers", async () => {
    await expect(add(operator)).rejects.toThrow();
    await expect(add(viewer)).rejects.toThrow();
  });
  test("a number that is already known is pointed out before a second file is made", async () => {
    const phone = "+201555555555";
    await add(gm, { name: "الأصلي", phone });
    const input = { name: "النسخة", source: "ads" as const, contactName: "منى", phone, serviceIds: [] };
    expect(await createCustomer(gm, input)).toEqual({ id: null, twin: "الأصلي" });
    expect((await createCustomer(gm, { ...input, samePhone: true })).id).toBeTruthy();
  });
  test("two people adding one number at the same moment do not make two customers", async () => {
    const input = { name: "سباق", source: "ads" as const, contactName: "منى", phone: "+201555555556", serviceIds: [] };
    const made = await Promise.all([createCustomer(gm, input), createCustomer(seller, input)]);
    expect(made.filter((m) => m.id)).toHaveLength(1);
    expect(made.find((m) => !m.id)).toEqual({ id: null, twin: "سباق" });
  });
  test("a seller hears about a customer added in their name, and nobody about their own", async () => {
    const told = async (customerId: string) =>
      (await db.select().from(notifications).where(eq(notifications.customerId, customerId))).map((n) => n.userId);
    expect(await told(await add(manager, { ownerId: other.id }))).toEqual([other.id]);
    expect(await told(await add(seller))).toEqual([]);
  });
  test("the story of a customer starts with their arrival, although one moment wrote two lines", async () => {
    for (let i = 0; i < 8; i++) {
      const story = await customerStory(await add(seller), 10);
      expect(story.at(-1)?.title).toBe("ضاف العميل");
    }
  });
});

describe("two windows open on the same thing", () => {
  test("each saves what it changed, and leaves the rest as it is by then", async () => {
    const customerId = await add(seller);
    const open = async () => (await customerFile(seller, customerId))?.contacts ?? [];
    const [first] = await open();
    if (!first) throw new Error("no contact");
    const { id, name, title, phone, email, isPrimary } = first;
    const was = { name, title, phone, email, isPrimary };
    await saveContact(seller, { ...was, customerId, id, name: "منى الجديدة", was });
    await saveContact(manager, { ...was, customerId, id, phone: "+201234567899", was });
    expect((await open())[0]).toMatchObject({ name: "منى الجديدة", phone: "+201234567899", isPrimary: true });
    // Somebody else became the first one to call meanwhile: saving a title does not take it back.
    const second = { name: "سامي", title: null, phone: null, email: null, isPrimary: true };
    await saveContact(seller, { ...second, customerId });
    await saveContact(manager, { ...was, customerId, id, title: "المدير", was });
    expect((await open()).filter((c) => c.isPrimary).map((c) => c.name)).toEqual(["سامي"]);

    await saveBranch(seller, { customerId, name: "فرع", city: null, mapsUrl: null });
    const place = async () => (await customerFile(seller, customerId))?.branches[0];
    const branchId = (await place())?.id as string;
    const then = { name: "فرع", city: null, mapsUrl: null };
    await saveBranch(seller, { ...then, customerId, id: branchId, name: "فرع المعادي", was: then });
    await saveBranch(manager, { ...then, customerId, id: branchId, city: "القاهرة", was: then });
    await saveBranch(manager, { ...then, customerId, id: branchId, was: then });
    expect(await place()).toMatchObject({ name: "فرع المعادي", city: "القاهرة" });
  });
});

describe("who is responsible", () => {
  test("a manager hands over; the history says to whom", async () => {
    const id = await add(manager);
    expect(await ownerOf(id)).toBeUndefined();
    await assignCustomers(manager, { customerIds: [id], userId: seller.id });
    expect(await ownerOf(id)).toBe(seller.id);
    await assignCustomers(manager, { customerIds: [id], userId: other.id });
    expect(await ownerOf(id)).toBe(other.id);
    expect(await customerFile(seller, id)).toBeNull();
    expect((await customerStory(id, 10)).map((e) => e.title)).toContain(`خلّى ${other.name} مسؤول المبيعات`);
  });
  test("employees, viewers and other departments cannot", async () => {
    const id = await add(seller);
    for (const who of [seller, viewer, operator, await actorFor("operations.manager")]) {
      await expect(assignCustomers(who, { customerIds: [id], userId: other.id })).rejects.toThrow();
    }
    expect(await ownerOf(id)).toBe(seller.id);
  });
  test("nor to someone without that job or in another department", async () => {
    const id = await add(manager);
    await expect(assignCustomers(gm, { customerIds: [id], userId: operator.id })).rejects.toThrow();
    await expect(
      assignCustomers(manager, { customerIds: [id], userId: operator.id, slot: "operations" }),
    ).rejects.toThrow();
  });
  test("a group is assigned entirely or not at all", async () => {
    const mine = await add(manager);
    const [foreign] = await listCustomers(gm, ask({ stage: "done" }));
    await expect(
      assignCustomers(gm, { customerIds: [mine, foreign?.id as string], userId: seller.id }),
    ).rejects.toThrow();
    expect(await ownerOf(mine)).toBeUndefined();
  });
  test("BR-05: of two claims at once exactly one wins", async () => {
    const both = [operator, await actorFor("technical")] as const;
    const [row] = await listCustomers(gm, ask({ stage: "operations", unowned: "1" }));
    const id = row?.id as string;
    // Both already work on this customer in another role, so both may see it.
    await db
      .insert(customerOwners)
      .values([
        { customerId: id, slot: "technical", userId: both[1].id },
        { customerId: id, slot: "account_manager", userId: both[0].id },
      ])
      .onConflictDoUpdate({
        target: [customerOwners.customerId, customerOwners.slot],
        set: { userId: sql`excluded.user_id` },
      });
    const results = await Promise.allSettled(both.map((who) => claimSlot(who, { customerId: id, slot: "operations" })));
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(
      await db.$count(
        events,
        and(eq(events.customerId, id), eq(events.type, "customer.claimed"), sql`data->>'slot' = 'operations'`),
      ),
    ).toBe(1);
  });
  test("sales leads are handed out, never claimed", async () => {
    await expect(claimSlot(manager, { customerId: await add(manager), slot: "sales" })).rejects.toThrow();
  });
  test("nobody takes up getting a customer ready once that is over", async () => {
    const accounts = await actorFor("accounts");
    const id = await add(manager);
    await db.update(customers).set({ stage: "subscription" }).where(eq(customers.id, id));
    const slot = async () => (await customerFile(accounts, id))?.slots.find((s) => s.slot === "onboarding");
    expect(await slot()).toMatchObject({ owner: null, claimable: false });
    await expect(claimSlot(accounts, { customerId: id, slot: "onboarding" })).rejects.toThrow("خلص");
    await db.update(customers).set({ stage: "onboarding" }).where(eq(customers.id, id));
    expect(await slot()).toMatchObject({ claimable: true });
  });
  test("a manager only picks from their own department", async () => {
    const names = (await listAssignees(manager)).map((p) => p.id);
    expect(names).toContain(seller.id);
    expect(names).not.toContain(operator.id);
    expect(await listAssignees(seller)).toEqual([]);
  });
});

describe("the file", () => {
  test("is invisible to others, for reading and for writing", async () => {
    const id = await add(seller);
    expect(await customerFile(other, id)).toBeNull();
    await expect(logUpdate(other, { customerId: id, type: "call", body: "x" })).rejects.toThrow("مش موجود");
    expect(await customerFile(viewer, id)).toMatchObject({ abilities: { update: false, assign: false } });
    await expect(logUpdate(viewer, { customerId: id, type: "call", body: "x" })).rejects.toThrow("صلاحياتك");
  });
  test("a call resets the follow-up clock, an internal note does not", async () => {
    const id = await add(seller);
    const deal = () => db.query.deals.findFirst({ where: eq(deals.customerId, id) });
    await logUpdate(seller, { customerId: id, type: "note", body: "للتذكير" });
    expect((await deal())?.lastContactAt).toBeNull();
    await logUpdate(seller, { customerId: id, type: "call", body: "رد وطلب عرض" });
    expect((await deal())?.lastContactAt).not.toBeNull();
  });
  test("there is always exactly one primary contact", async () => {
    const id = await add(seller);
    const person = { customerId: id, title: null, phone: null, email: null };
    await saveContact(seller, { ...person, name: "تاني", isPrimary: true });
    const list = () => db.select().from(contacts).where(eq(contacts.customerId, id));
    expect((await list()).filter((c) => c.isPrimary).map((c) => c.name)).toEqual(["تاني"]);
    const main = (await list()).find((c) => c.isPrimary);
    await saveContact(seller, { ...person, id: main?.id, name: "تاني", isPrimary: false });
    expect((await list()).filter((c) => c.isPrimary)).toHaveLength(1);
    await expect(removeContact(seller, { customerId: id, id: main?.id as string })).rejects.toThrow();
  });
  test("a contact cannot be edited through someone else's customer", async () => {
    const [a, b] = [await add(seller), await add(other)];
    const victim = await db.query.contacts.findFirst({ where: eq(contacts.customerId, b) });
    const change = {
      customerId: a,
      id: victim?.id,
      name: "مخترق",
      title: null,
      phone: null,
      email: null,
      isPrimary: false,
    };
    await expect(saveContact(seller, change)).rejects.toThrow();
    expect((await db.query.contacts.findFirst({ where: eq(contacts.id, victim?.id as string) }))?.name).toBe("منى");
  });
  test("a service switched twice leaves one line in the history", async () => {
    const id = await add(seller);
    const [service] = await listServices();
    const input = { customerId: id, serviceId: service?.id as string, on: true };
    await toggleService(seller, input);
    await toggleService(seller, input);
    expect(await db.$count(events, and(eq(events.customerId, id), eq(events.type, "service.added")))).toBe(1);
  });
  test("a note reaches the owner's board until they finish it", async () => {
    const id = await add(seller);
    const ask = { customerId: id, kind: "task" as const };
    const waiting = async () => (await needsYou(seller)).filter((n) => n.kind === "note" && n.customer?.id === id);
    await expect(addNote(manager, { ...ask, toUserId: other.id, body: "كلّمه" })).rejects.toThrow();
    await addNote(manager, { ...ask, toUserId: seller.id, body: "كلّمه النهارده" });
    const [note] = await waiting();
    expect(note).toMatchObject({ title: "كلّمه النهارده", by: manager.name });
    await answerNote(other, { id: note?.id as string, reply: null });
    expect(await waiting()).toHaveLength(1);
    await answerNote(seller, { id: note?.id as string, reply: null });
    expect(await waiting()).toHaveLength(0);
  });
});

describe("files", () => {
  const pdf = { name: "عقد.pdf", content: new TextEncoder().encode("%PDF-1.4"), receipt: false };
  test("are kept, listed, and closed to everyone else", async () => {
    const id = await add(seller);
    await addFile(seller, id, pdf);
    const [stored] = await customerFiles(id);
    expect(stored).toMatchObject({ name: "عقد.pdf", mime: "application/pdf", size: 8 });
    expect(await findFile(seller, stored?.id as string)).not.toBeNull();
    expect(await findFile(other, stored?.id as string)).toBeNull();
    await expect(addFile(viewer, id, pdf)).rejects.toThrow();
  });
  test("anything that could run in a browser is refused", async () => {
    const id = await add(seller);
    for (const name of ["x.svg", "x.html", "x.pdf.js", "noextension"])
      await expect(addFile(seller, id, { ...pdf, name })).rejects.toThrow();
    expect(await db.$count(files, eq(files.customerId, id))).toBe(0);
  });
  test("a receipt belongs to a won deal and completes the file", async () => {
    await expect(addFile(gm, await add(gm), { ...pdf, receipt: true })).rejects.toThrow();
    const won = await listCustomers(gm, ask({ stage: "subscription" }));
    const files = await Promise.all(won.map((c) => customerFile(gm, c.id)));
    const id = files.find((f) => f?.gaps.length)?.id as string;
    expect((await customerFile(gm, id))?.gaps.map((g) => g.key)).toEqual(["receipt"]);
    await addFile(gm, id, { ...pdf, receipt: true });
    expect((await customerFile(gm, id))?.gaps).toEqual([]);
  });
});

test("the list stays quick with ten thousand customers", async () => {
  await db.execute(sql`insert into customers (name) select 'شركة رقم ' || i from generate_series(1, 10000) i`);
  await db.execute(
    sql`insert into deals (customer_id, "column", value) select id, 'follow_up', 100000 from customers where name like 'شركة رقم %'`,
  );
  await db.execute(sql`analyze`);
  for (const [who, params] of [
    [gm, {}],
    [gm, { sort: "value", stage: "sales", is: "due" }],
    [gm, { q: "رقم 99" }],
    [seller, {}],
  ] as const) {
    const query = ask(params);
    const start = performance.now();
    await Promise.all([listCustomers(who, query), summariseCustomers(who, query)]);
    const took = performance.now() - start;
    console.log(`${who.level} ${JSON.stringify(params)}: ${Math.round(took)} ms`);
    expect(took).toBeLessThan(800);
  }
  await db.delete(deals).where(sql`customer_id in (select id from customers where name like 'شركة رقم %')`);
  await db.delete(rooms).where(sql`customer_id in (select id from customers where name like 'شركة رقم %')`);
  await db.delete(customers).where(sql`name like 'شركة رقم %'`);
});
