import { rm } from "node:fs/promises";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { cairoDay } from "@/lib/dates";
import { leadSchema } from "@/lib/lead";
import { describeNotice } from "@/lib/notices";
import { splitPayments } from "@/lib/payments";
import type { Actor } from "@/lib/policy";
import { db, pool } from "@/server/db";
import {
  branches,
  customerOwners,
  customers,
  deals,
  events,
  files,
  instalments,
  lostReasons,
  notifications,
  onboardings,
  plans,
  services,
  subscriptions,
  users,
  webLeads,
} from "@/server/db/schema";
import { customerFile, logUpdate, removeBranch, saveBranch, toggleService } from "@/server/domain/customer-file";
import { assignCustomers, claimSlot, createCustomer } from "@/server/domain/customers";
import { addFile } from "@/server/domain/files";
import { receiveLead } from "@/server/domain/leads";
import {
  addRequirement,
  checklist,
  completeOnboarding,
  dropRequirement,
  onboardingBoard,
  receiveRequirement,
  resumeOnboarding,
  waitForCustomer,
} from "@/server/domain/onboarding";
import {
  changeOffer,
  correctDeal,
  dealChoices,
  followUp,
  loseDeal,
  salesBoard,
  type Won,
  winDeal,
} from "@/server/domain/sales";
import { env } from "@/server/env";
import { actorFor } from "./actor";

let gm: Actor;
let manager: Actor;
let seller: Actor;
let viewer: Actor;
let clerk: Actor;
let relations: Actor;
let accounts: Actor;
let choices: Awaited<ReturnType<typeof dealChoices>>;
beforeAll(async () => {
  [gm, manager, seller, viewer, clerk, relations, accounts] = (await Promise.all(
    ["gm", "sales.manager", "sales", "viewer", "onboarding", "relationship.manager", "accounts"].map(actorFor),
  )) as [Actor, Actor, Actor, Actor, Actor, Actor, Actor];
  choices = await dealChoices();
});
afterAll(async () => {
  await pool.end();
  await rm(env.STORAGE_DIR, { recursive: true, force: true });
});

let n = 0;
const add = async (actor = seller) => {
  const phone = `+20111000${String(++n).padStart(4, "0")}`;
  const { id } = await createCustomer(actor, {
    name: `صفقة اختبار ${n}`,
    source: "ads",
    contactName: "منى",
    phone,
    serviceIds: [],
  });
  return id as string;
};
const plan = (name: string) => choices.plans.find((p) => p.name === name)?.id as string;
const today = cairoDay();
const receipt = { name: "receipt.png", content: new Uint8Array([1, 2, 3]) };
const terms = (customerId: string, over: Partial<Won> = {}): Won => ({
  customerId,
  planId: plan("سنوي"),
  value: 1_000_000,
  paidOn: today,
  branchesCount: 2,
  payments: splitPayments(1_000_000, 3, today),
  ...over,
});
const dealOf = (id: string) => db.query.deals.findFirst({ where: eq(deals.customerId, id) });
const customerOf = (id: string) => db.query.customers.findFirst({ where: eq(customers.id, id) });
const typesOf = async (id: string) =>
  (await db.select().from(events).where(eq(events.customerId, id))).map((e) => e.type);
const reason = () => choices.reasons[0]?.id as string;

describe("sales", () => {
  test("BR-01, BR-03: a won deal opens onboarding, payments and a waiting subscription together", async () => {
    const id = await add();
    await saveBranch(seller, { customerId: id, name: "فرع المعادي", city: null, mapsUrl: null });
    await winDeal(seller, terms(id), receipt);
    expect(await dealOf(id)).toMatchObject({ column: "won", value: 1_000_000, branchesCount: 2, paidOn: today });
    expect(await customerOf(id)).toMatchObject({ stage: "onboarding" });
    expect((await dealOf(id))?.receiptFileId).toBeTruthy();
    const places = await db.select().from(branches).where(eq(branches.customerId, id));
    expect(places.map((b) => b.name).sort()).toEqual(["فرع 2", "فرع المعادي"]);
    const wanted = await checklist(id);
    // 3 for the customer, 2 for each of the two branches
    expect(wanted).toHaveLength(7);
    expect(wanted.slice(0, 3).every((r) => r.branch === null)).toBe(true);
    const parts = await db
      .select()
      .from(instalments)
      .where(eq(instalments.dealId, (await dealOf(id))?.id as string));
    expect(parts.reduce((sum, p) => sum + p.amount, 0)).toBe(1_000_000);
    expect(await db.query.subscriptions.findFirst({ where: eq(subscriptions.customerId, id) })).toMatchObject({
      paidOn: today,
      startsOn: null,
      lockedAt: null,
    });
    expect(await typesOf(id)).toContain("deal.won");
  });
  test("a receipt is a picture or a PDF", async () => {
    const id = await add();
    for (const name of ["r.zip", "r.docx", "receipt"])
      await expect(winDeal(seller, terms(id), { ...receipt, name })).rejects.toThrow("صورة أو PDF");
    expect(await dealOf(id)).toMatchObject({ column: "new" });
    await winDeal(seller, terms(id), { ...receipt, name: "R.PDF" });
    await expect(addFile(seller, id, { ...receipt, name: "r.xlsx", receipt: true })).rejects.toThrow("صورة أو PDF");
    await addFile(seller, id, { ...receipt, name: "عقد.docx", receipt: false });
  });
  test("an offer has a value or none, never zero", async () => {
    const id = await add();
    await expect(changeOffer(seller, { customerId: id, planId: null, value: 0 })).rejects.toThrow("أكبر من صفر");
    await changeOffer(seller, { customerId: id, planId: plan("شهري"), value: null });
    expect(await dealOf(id)).toMatchObject({ value: null });
  });
  test("a one-time service has no subscription", async () => {
    const id = await add();
    await winDeal(seller, terms(id, { planId: plan("خدمة لمرة واحدة") }), receipt);
    expect(await db.$count(subscriptions, eq(subscriptions.customerId, id))).toBe(0);
  });
  test("anything wrong and nothing at all happens", async () => {
    const id = await add();
    const tomorrow = cairoDay(new Date(Date.now() + 86_400_000));
    const bad: [Partial<Won>, string][] = [
      [{ value: 0 }, "قيمة"],
      [{ paidOn: tomorrow }, "لسه ما جاش"],
      [{ payments: splitPayments(900_000, 2, today) }, "مجموع"],
      [{ payments: [] }, "عدد الدفعات"],
      [{ planId: crypto.randomUUID() }, "الخطة"],
    ];
    for (const [over, message] of bad) await expect(winDeal(seller, terms(id, over), receipt)).rejects.toThrow(message);
    await expect(winDeal(seller, terms(id), { ...receipt, name: "receipt.svg" })).rejects.toThrow("صورة أو PDF");
    await expect(winDeal(seller, terms(id), { ...receipt, content: new Uint8Array() })).rejects.toThrow("فاضي");
    expect(await dealOf(id)).toMatchObject({ column: "new" });
    expect(await db.$count(files, eq(files.customerId, id))).toBe(0);
    expect(await db.$count(onboardings, eq(onboardings.customerId, id))).toBe(0);
  });
  test("fewer branches than recorded is refused until one is removed", async () => {
    const id = await add();
    for (const name of ["أول", "تاني"]) await saveBranch(seller, { customerId: id, name, city: null, mapsUrl: null });
    await expect(winDeal(seller, terms(id, { branchesCount: 1 }), receipt)).rejects.toThrow("فرعين");
    const [first] = await db.select().from(branches).where(eq(branches.customerId, id));
    await removeBranch(seller, { customerId: id, id: first?.id as string });
    await winDeal(seller, terms(id, { branchesCount: 1 }), receipt);
    const [left] = await db.select().from(branches).where(eq(branches.customerId, id));
    await expect(removeBranch(seller, { customerId: id, id: left?.id as string })).rejects.toThrow("اتكسبت");
  });
  test("two people closing the same deal: only one wins it", async () => {
    const id = await add();
    const results = await Promise.allSettled([
      winDeal(seller, terms(id), receipt),
      winDeal(manager, terms(id), receipt),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await db.$count(files, eq(files.customerId, id))).toBe(1);
  });
  test("BR-02: losing needs a reason, and a lost deal can come back", async () => {
    const id = await add();
    await expect(loseDeal(seller, { customerId: id, reasonId: crypto.randomUUID(), note: null })).rejects.toThrow();
    await loseDeal(seller, { customerId: id, reasonId: reason(), note: "غالي" });
    expect(await dealOf(id)).toMatchObject({ column: "lost", lostNote: "غالي" });
    await expect(winDeal(seller, terms(id), receipt)).rejects.toThrow("رجّعها للمتابعة");
    await followUp(seller, id);
    expect(await dealOf(id)).toMatchObject({ column: "follow_up", lostReasonId: null, closedAt: null });
    expect(await typesOf(id)).toEqual(expect.arrayContaining(["deal.lost", "deal.reopened"]));
  });
  test("a won deal never goes back", async () => {
    const id = await add();
    await winDeal(seller, terms(id), receipt);
    await expect(followUp(gm, id)).rejects.toThrow("ما بترجعش");
    await expect(loseDeal(gm, { customerId: id, reasonId: reason(), note: null })).rejects.toThrow("اتكسبت");
  });
  test("the first contact starts the follow-up, a note does not", async () => {
    const id = await add();
    await logUpdate(seller, { customerId: id, type: "note", body: "للتذكير" });
    expect(await dealOf(id)).toMatchObject({ column: "new" });
    await logUpdate(seller, { customerId: id, type: "call", body: "رد" });
    expect(await dealOf(id)).toMatchObject({ column: "follow_up" });
  });
  test("the offer changes while the deal is open; afterwards only a manager corrects it", async () => {
    const id = await add();
    await changeOffer(seller, { customerId: id, planId: plan("شهري"), value: 450_000 });
    expect(await dealOf(id)).toMatchObject({ value: 450_000 });
    await winDeal(seller, terms(id), receipt);
    await expect(changeOffer(seller, { customerId: id, planId: null, value: 1 })).rejects.toThrow();
    const fix = { ...terms(id), value: 500_000, payments: splitPayments(500_000, 1, today) };
    await expect(correctDeal(seller, fix)).rejects.toThrow("صلاحياتك");
    await correctDeal(manager, fix);
    expect(await dealOf(id)).toMatchObject({ value: 500_000 });
    expect(await db.$count(subscriptions, eq(subscriptions.customerId, id))).toBe(1);
    const dealId = (await dealOf(id))?.id as string;
    await db.update(instalments).set({ receivedAt: new Date() }).where(eq(instalments.dealId, dealId));
    await expect(correctDeal(manager, fix)).rejects.toThrow("اتأكد استلامها");
  });
  test("a correction starts from the payments that were agreed", async () => {
    const id = await add();
    const agreed = splitPayments(1_000_000, 3, today);
    await winDeal(seller, terms(id, { payments: agreed }), receipt);
    expect((await customerFile(manager, id))?.deal?.payments).toEqual(agreed);
    // Whoever prepares the customer reads the file, but not what is still to be paid.
    await claimSlot(clerk, { customerId: id, slot: "onboarding" });
    expect((await customerFile(clerk, id))?.deal?.payments).toEqual([]);
  });
  test("what was switched off while the window was open is refused, except for whoever has it already", async () => {
    const [id, other] = [await add(), await add()];
    const [monthly, yearly] = [plan("شهري"), plan("سنوي")];
    await changeOffer(seller, { customerId: id, planId: monthly, value: 1_000 });
    await winDeal(seller, terms(other, { planId: monthly }), receipt);
    const [reasonId, serviceId] = [reason(), (await db.query.services.findFirst())?.id as string];
    const active = async (on: boolean) => {
      await db.update(plans).set({ active: on }).where(eq(plans.id, monthly));
      await db.update(lostReasons).set({ active: on }).where(eq(lostReasons.id, reasonId));
      await db.update(services).set({ active: on }).where(eq(services.id, serviceId));
    };
    await active(false);
    try {
      await expect(winDeal(seller, terms(id, { planId: monthly }), receipt)).rejects.toThrow("اتوقفت");
      await expect(loseDeal(seller, { customerId: id, reasonId, note: null })).rejects.toThrow("اتوقف");
      await expect(toggleService(seller, { customerId: id, serviceId, on: true })).rejects.toThrow("اتوقفت");
      await toggleService(seller, { customerId: id, serviceId, on: false });
      const fresh = { name: "بخدمة متوقفة", source: "other" as const, contactName: "حد", phone: "+201277700011" };
      await expect(createCustomer(seller, { ...fresh, serviceIds: [serviceId] })).rejects.toThrow("اتوقفت");
      expect(await db.$count(customers, eq(customers.name, fresh.name))).toBe(0);
      // The one that was agreed stays possible, for a new value or a correction.
      await changeOffer(seller, { customerId: id, planId: monthly, value: 2_000 });
      await correctDeal(manager, terms(other, { planId: monthly }));
      await changeOffer(seller, { customerId: id, planId: yearly, value: 2_000 });
      await expect(changeOffer(seller, { customerId: id, planId: monthly, value: 1 })).rejects.toThrow("اتوقفت");
      const { key } = (await db.query.services.findFirst({ where: eq(services.id, serviceId) })) ?? {};
      const asked = { name: "خدمة متوقفة", phone: "01277700010", service: key ?? "" };
      await receiveLead(leadSchema.parse(asked));
      const made = await db.query.customers.findFirst({ where: eq(customers.name, "خدمة متوقفة") });
      const file = await customerFile(manager, made?.id as string);
      expect(file).toMatchObject({ request: { service: asked.service } });
      expect(file?.services.some((s) => s.on)).toBe(false);
    } finally {
      await active(true);
    }
  });
  test("the board: own deals only, and old closed ones on request", async () => {
    const id = await add();
    await loseDeal(seller, { customerId: id, reasonId: reason(), note: null });
    await db
      .update(deals)
      .set({ closedAt: new Date(Date.now() - 40 * 86_400_000) })
      .where(eq(deals.customerId, id));
    const ids = async (actor: Actor, all: boolean) => (await salesBoard(actor, { all })).map((c) => c.id);
    expect(await ids(seller, false)).not.toContain(id);
    expect(await ids(seller, true)).toContain(id);
    expect(await ids(manager, true)).toContain(id);
    expect(await ids(await actorFor("sales2"), true)).not.toContain(id);
    await expect(followUp(viewer, id)).rejects.toThrow("صلاحياتك");
  });
});

describe("onboarding", () => {
  const won = async (over: Partial<Won> = {}) => {
    const id = await add();
    await winDeal(seller, terms(id, { branchesCount: 1, ...over }), receipt);
    return id;
  };
  const columnOf = async (id: string) =>
    (await db.query.onboardings.findFirst({ where: eq(onboardings.customerId, id) }))?.column;
  const receiveAll = async (id: string) => {
    for (const r of await checklist(id)) await receiveRequirement(clerk, { customerId: id, id: r.id, received: true });
  };

  test("BR-05: the whole team sees it, the first to claim has it, the rest hear why not", async () => {
    const id = await won();
    const card = async (actor: Actor) => (await onboardingBoard(actor, { all: false })).find((c) => c.id === id);
    expect(await card(clerk)).toMatchObject({ claimable: true, missing: 5, total: 5 });
    expect(await card(accounts)).toMatchObject({ claimable: true });
    await expect(waitForCustomer(clerk, { customerId: id, waitingFor: "صور" })).rejects.toThrow("صلاحياتك");
    const claims = await Promise.allSettled(
      [clerk, accounts].map((a) => claimSlot(a, { customerId: id, slot: "onboarding" })),
    );
    expect(claims.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(claims.find((r) => r.status === "rejected")).toMatchObject({ reason: { message: "زميلك سبقك واستلمه." } });
    // A double click: whoever has it is not told that a colleague was faster.
    const winner = claims[0]?.status === "fulfilled" ? clerk : accounts;
    await claimSlot(winner, { customerId: id, slot: "onboarding" });
    expect((await typesOf(id)).filter((t) => t === "customer.claimed")).toHaveLength(2);
    expect(await columnOf(id)).toBe("in_progress");
    const loser = claims[0]?.status === "fulfilled" ? accounts : clerk;
    expect(await customerFile(loser, id)).toBeNull();
  });
  test("a manager handing it out starts it as well", async () => {
    const id = await won();
    await assignCustomers(relations, { customerIds: [id], userId: clerk.id });
    expect(await columnOf(id)).toBe("in_progress");
  });
  test("BR-04: complete only when everything arrived, and then the customer moves on", async () => {
    const id = await won();
    await expect(completeOnboarding(relations, id)).rejects.toThrow("يستلم");
    await claimSlot(clerk, { customerId: id, slot: "onboarding" });
    await expect(completeOnboarding(clerk, id)).rejects.toThrow("5 متطلبات");
    await waitForCustomer(clerk, { customerId: id, waitingFor: "صور الفرع" });
    expect(await columnOf(id)).toBe("awaiting_customer");
    await resumeOnboarding(clerk, id);
    await receiveAll(id);
    expect(await completeOnboarding(clerk, id)).toBe("operations");
    expect(await customerOf(id)).toMatchObject({ stage: "operations" });
    await expect(resumeOnboarding(clerk, id)).rejects.toThrow("اكتمل");
    const [first] = await checklist(id);
    await expect(
      receiveRequirement(clerk, { customerId: id, id: first?.id as string, received: false }),
    ).rejects.toThrow("اكتمل");
  });
  test("a one-time service goes to its own stage", async () => {
    const id = await won({ planId: plan("خدمة لمرة واحدة") });
    await claimSlot(clerk, { customerId: id, slot: "onboarding" });
    await receiveAll(id);
    await completeOnboarding(clerk, id);
    expect(await customerOf(id)).toMatchObject({ stage: "one_time" });
  });
  test("the seller watches but does not tick; dropping is for managers", async () => {
    const id = await won();
    await claimSlot(clerk, { customerId: id, slot: "onboarding" });
    const [first] = await checklist(id);
    const target = { customerId: id, id: first?.id as string };
    await expect(receiveRequirement(seller, { ...target, received: true })).rejects.toThrow("صلاحياتك");
    await expect(dropRequirement(clerk, target)).rejects.toThrow("صلاحياتك");
    await dropRequirement(relations, target);
    await addRequirement(clerk, { customerId: id, branchId: null, label: "كود التفعيل" });
    const labels = (await checklist(id)).map((r) => r.label);
    expect(labels).toHaveLength(5);
    expect(labels).toContain("كود التفعيل");
  });
  test("a requirement cannot be reached through another customer", async () => {
    const [mine, other] = [await won(), await won()];
    await claimSlot(clerk, { customerId: mine, slot: "onboarding" });
    const [foreign] = await checklist(other);
    await expect(
      receiveRequirement(clerk, { customerId: mine, id: foreign?.id as string, received: true }),
    ).rejects.toThrow("مش موجود");
  });
  test("a branch added on the way brings its own requirements", async () => {
    const id = await won();
    await saveBranch(seller, { customerId: id, name: "فرع جديد", city: null, mapsUrl: null });
    expect((await checklist(id)).filter((r) => r.branch?.name === "فرع جديد")).toHaveLength(2);
  });
});

describe("website requests", () => {
  const lead = (over: object = {}) =>
    leadSchema.parse({
      name: "مطعم الموقع",
      phone: "01277700001",
      email: "owner@example.com",
      service: "إداره الحساب والسمعه",
      branches: [{ name: "فرع طنطا", city: "الغربية" }],
      ...over,
    });
  const byName = (name: string) => db.query.customers.findFirst({ where: eq(customers.name, name) });

  test("becomes a new lead with its branches and service, and keeps the original", async () => {
    expect(await receiveLead(lead())).toBe("created");
    const customer = await byName("مطعم الموقع");
    const file = await customerFile(manager, customer?.id as string);
    expect(file).toMatchObject({
      source: "website",
      primary: { phone: "+201277700001", email: "owner@example.com" },
      branches: [{ name: "فرع طنطا" }],
      request: { service: "إداره الحساب والسمعه" },
      deal: { column: "new" },
    });
    expect(file?.services.filter((s) => s.on).map((s) => s.name)).toEqual(["إدارة الحساب والسمعة"]);
  });
  test("fields that were left empty, and characters the database refuses, do not lose the request", async () => {
    const empty = { phone: "01277700009", email: "", contactName: " ", service: "", message: "أهلًا\0 بيكم" };
    expect(await receiveLead(lead({ name: "مطعم ناقص", ...empty, branches: [{ name: "فرع", city: "" }] }))).toBe(
      "created",
    );
    const file = await customerFile(manager, (await byName("مطعم ناقص"))?.id as string);
    expect(file).toMatchObject({ primary: { name: "مطعم ناقص", email: null }, request: { message: "أهلًا بيكم" } });
    expect(leadSchema.safeParse({ name: "", phone: "01277700009" }).success).toBe(false);
    expect(leadSchema.safeParse({ name: "مطعم", phone: "" }).success).toBe(false);
    expect(leadSchema.safeParse({ name: "مطعم", phone: "01277700009", email: "x" }).success).toBe(false);
  });
  test("the same form sent twice counts once", async () => {
    expect(await receiveLead(lead())).toBe("resent");
    const customer = await byName("مطعم الموقع");
    expect(await db.$count(webLeads, eq(webLeads.customerId, customer?.id as string))).toBe(1);
  });
  test("a lost customer who asks again is followed up again", async () => {
    const id = (await byName("مطعم الموقع"))?.id as string;
    await loseDeal(manager, { customerId: id, reasonId: reason(), note: null });
    expect(await receiveLead(lead({ message: "غيرت رأيي" }))).toBe("known");
    expect(await dealOf(id)).toMatchObject({ column: "follow_up", needsFollowUp: true });
    expect(await typesOf(id)).toContain("lead.repeated");
  });
  test("a lost customer of somebody who left comes back without anybody, so the manager hands them out", async () => {
    const id = (await byName("مطعم الموقع"))?.id as string;
    const [left] = await db
      .insert(users)
      .values({ name: "مشي", email: `left.${id}@example.com` })
      .returning();
    await loseDeal(manager, { customerId: id, reasonId: reason(), note: null });
    await db.delete(customerOwners).where(eq(customerOwners.customerId, id));
    await db.insert(customerOwners).values({ customerId: id, slot: "sales", userId: left?.id as string });
    await db
      .update(users)
      .set({ status: "disabled" })
      .where(eq(users.id, left?.id as string));
    expect(await receiveLead(lead({ message: "رجعت تاني" }))).toBe("known");
    expect(await dealOf(id)).toMatchObject({ column: "follow_up" });
    expect(await db.$count(customerOwners, eq(customerOwners.customerId, id))).toBe(0);
    expect(await typesOf(id)).toContain("customer.released");
  });
  test("a customer we already have who asks for more is heard by whoever looks after them", async () => {
    const phone = "01277700003";
    await receiveLead(lead({ name: "عميل حالي", phone }));
    const customerId = (await byName("عميل حالي"))?.id as string;
    await db.update(deals).set({ column: "won" }).where(eq(deals.customerId, customerId));
    await db.update(customers).set({ stage: "done" }).where(eq(customers.id, customerId));
    await db.insert(customerOwners).values({ customerId, slot: "sales", userId: seller.id });
    const heard = async () =>
      (
        await db
          .select({ userId: notifications.userId })
          .from(notifications)
          .where(and(eq(notifications.customerId, customerId), eq(notifications.type, "lead.repeated")))
      ).map((x) => x.userId);
    expect(await receiveLead(lead({ name: "عميل حالي", phone, message: "محتاج فرع" }))).toBe("known");
    expect(await heard()).toEqual([manager.id]);
    await db.insert(customerOwners).values({ customerId, slot: "account_manager", userId: accounts.id });
    await receiveLead(lead({ name: "عميل حالي", phone, message: "محتاج فرعين" }));
    expect((await heard()).sort()).toEqual([manager.id, accounts.id].sort());
    expect(describeNotice("lead.repeated", {})).toContain("طلب جديد من الموقع");
  });
  test("five at once from one number make one customer", async () => {
    const sent = Array.from({ length: 5 }, (_, i) =>
      receiveLead(lead({ name: "سباق من الموقع", phone: "01277700002", message: `رقم ${i}` })),
    );
    expect((await Promise.all(sent)).filter((o) => o === "created")).toHaveLength(1);
    expect(await db.$count(customers, eq(customers.name, "سباق من الموقع"))).toBe(1);
  });
  test("a number we cannot call is refused", () =>
    expect(receiveLead(lead({ phone: "12345" }))).rejects.toThrow("phone"));
});
