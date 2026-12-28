/**
 * Fictional data for trying the system locally. Every name, number and amount is made up.
 * `pnpm db:seed` fills an empty database, `pnpm db:seed --reset` wipes it first.
 */
import { hashPassword } from "better-auth/crypto";
import { and, count, eq, inArray, sql } from "drizzle-orm";
import { addDays, cairoDay, monthOf, startOf } from "../src/lib/dates";
import type { EventData, EventType } from "../src/lib/events";
import type { JobFunction, Level, Stage } from "../src/lib/labels";
import type { NoticeData } from "../src/lib/notices";
import { toE164 } from "../src/lib/phone";
import { db, pool } from "../src/server/db";
import * as t from "../src/server/db/schema";
import { openReports } from "../src/server/domain/reports";
import { alertRenewals, renewalDates, subscriptionDates } from "../src/server/domain/subscriptions";
import { env } from "../src/server/env";
import { store } from "../src/server/storage";
import { fillLists, PLANS } from "./lists";

/** A white square, standing in for a photo of a receipt */
const RECEIPT = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/58BAwAI/AL+hc2rNAAAAABJRU5ErkJggg==",
  "base64",
);
const PASSWORD = "Bakhit-local-2026";
const DAY = 86_400_000;

const host = new URL(env.DATABASE_URL).hostname;
if (!["localhost", "127.0.0.1"].includes(host) || process.env.NODE_ENV === "production") {
  throw new Error(`Refusing to seed: ${host} is not a local database.`);
}
const [existing] = await db.select({ n: count() }).from(t.users);
if (existing?.n && !process.argv.includes("--reset")) {
  throw new Error("The database already has users. Run `pnpm db:seed --reset` to wipe it and start over.");
}

// The same data every time, so a screenshot or a bug report can be reproduced.
let state = 20261222;
const random = () => {
  state = (state + 0x6d2b79f5) | 0;
  let x = Math.imul(state ^ (state >>> 15), 1 | state);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32;
};
const between = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
const now = Date.now();
const ago = (days: number) => new Date(now - days * DAY - between(0, 5 * 60) * 60_000);
const day = (days: number) => cairoDay(new Date(now - days * DAY));

type Seat = { key: string; name: string; level: Level; department: string | null; functions: JobFunction[] };
const TEAM: Seat[] = [
  { key: "gm", name: "طارق المنشاوي", level: "gm", department: null, functions: ["management"] },
  { key: "sales.manager", name: "هبة الشناوي", level: "dept_manager", department: "sales", functions: ["sales"] },
  { key: "sales", name: "كريم عبدالعزيز فؤاد", level: "employee", department: "sales", functions: ["sales"] },
  { key: "sales2", name: "ندى الجمال", level: "employee", department: "sales", functions: ["sales"] },
  { key: "viewer", name: "سامح لطفي", level: "dept_viewer", department: "sales", functions: [] },
  {
    key: "relationship.manager",
    name: "رانيا البدري",
    level: "dept_manager",
    department: "relationship",
    functions: ["account_mgmt", "onboarding"],
  },
  { key: "onboarding", name: "محمود شاهين", level: "employee", department: "relationship", functions: ["onboarding"] },
  { key: "accounts", name: "إيمان الصاوي", level: "employee", department: "relationship", functions: ["account_mgmt"] },
  { key: "collections", name: "وليد حجازي", level: "employee", department: "relationship", functions: ["collections"] },
  {
    key: "operations.manager",
    name: "عمرو الدسوقي",
    level: "dept_manager",
    department: "operations",
    functions: ["operations"],
  },
  { key: "operations", name: "يارا الطحان", level: "employee", department: "operations", functions: ["operations"] },
  {
    key: "technical",
    name: "مصطفى النجار",
    level: "employee",
    department: "operations",
    functions: ["technical", "operations"],
  },
];

const BUSINESSES =
  `عيادات النور للأسنان|مطعم أبو شقرة البحري|صيدليات الحياة|جيم باور هاوس|معرض الأمل للسيارات|مدرسة الرواد الدولية|كافيه ركن القهوة|مركز الشفا للأشعة|شركة الفيروز للسياحة|حلواني القصر|مكتب العدل للمحاماة|مستشفى دار السلام|مغسلة كلين زون|أثاث بيت الياسمين|سنتر إبداع للغات|بصريات الرؤية|مصنع الدلتا للأغذية|عقارات المستقبل|صالون لمسة|ورشة الأسطى حسن|مخبز السنابل|فندق شاطئ المرجان|عيادة د. منى للجلدية|سوبر ماركت خير بلدنا|حضانة براعم|مطبعة الألوان|مركز صيانة تك فيكس|مزرعة الوادي|شركة نقل الصقر|استوديو لقطة|بيت الكباب|معمل الدقة للتحاليل|مكتبة سطور|شركة ضمان للتأمين|مركز سند للعلاج الطبيعي|محلات زينة للملابس|مجوهرات الماسة|أسماك المينا|قاعة أفراح ليالي|شركة بنيان للمقاولات|عيادة بيطري أليف|مدرسة قيادة أمان|تكييفات نسمة|زهور الربيع|شركة حلول للبرمجيات|مشويات الريف|أكاديمية كابتن|دار نقش للديكور|مركز نظرة للعيون|عطارة الأصيل`.split(
    "|",
  );
const PLACES = [
  ["مدينة نصر", "القاهرة"],
  ["المعادي", "القاهرة"],
  ["التجمع الخامس", "القاهرة"],
  ["الدقي", "الجيزة"],
  ["الشيخ زايد", "الجيزة"],
  ["سموحة", "الإسكندرية"],
  ["ميامي", "الإسكندرية"],
  ["المنصورة", "الدقهلية"],
  ["طنطا", "الغربية"],
  ["الغردقة", "البحر الأحمر"],
] as const;
const FIRST = ["أحمد", "محمد", "منى", "شريف", "دينا", "خالد", "سارة", "ياسر", "نهى", "حسام", "مروة", "عادل"];
const LAST = ["السيد", "عبدالرحمن", "الشافعي", "فاروق", "منصور", "البنا", "حلمي", "سليمان", "رمضان", "عطية"];
const TALK = [
  "طلب عرض سعر مفصّل للفروع",
  "هيراجع مع شريكه ويرد",
  "عجبه العرض وبيسأل عن التقسيط",
  "مستني يشوف نتايج عميل زيه",
  "طلب نكلمه بعد نهاية الشهر",
];

// Where the 50 customers stand. Lengths must add up to BUSINESSES.length.
type Scenario = {
  stage: Stage;
  deal: "new" | "follow_up" | "lost" | "won";
  wonAgo?: [number, number];
  onboarding?: "awaiting_pickup" | "in_progress" | "awaiting_customer";
  /** a month that ended without a renewal, and nobody in operations */
  expired?: boolean;
  /** a month that is about to end, and what the customer said about the next one */
  ending?: "none" | "followed_up" | "refused";
};
const repeat = (n: number, s: Scenario) => Array.from({ length: n }, () => s);
const SCENARIOS: Scenario[] = [
  ...repeat(5, { stage: "sales", deal: "new" }),
  ...repeat(7, { stage: "sales", deal: "follow_up" }),
  ...repeat(4, { stage: "sales", deal: "lost" }),
  ...repeat(3, { stage: "onboarding", deal: "won", wonAgo: [0, 3], onboarding: "awaiting_pickup" }),
  ...repeat(3, { stage: "onboarding", deal: "won", wonAgo: [2, 8], onboarding: "in_progress" }),
  ...repeat(3, { stage: "onboarding", deal: "won", wonAgo: [6, 12], onboarding: "awaiting_customer" }),
  ...repeat(8, { stage: "operations", deal: "won", wonAgo: [5, 12] }),
  ...repeat(6, { stage: "subscription", deal: "won", wonAgo: [30, 200] }),
  { stage: "subscription", deal: "won", wonAgo: [38, 41], ending: "none" },
  { stage: "subscription", deal: "won", wonAgo: [30, 34], ending: "none" },
  { stage: "subscription", deal: "won", wonAgo: [32, 36], ending: "followed_up" },
  { stage: "subscription", deal: "won", wonAgo: [30, 36], ending: "refused" },
  { stage: "subscription", deal: "won", wonAgo: [50, 58], expired: true },
  ...repeat(3, { stage: "one_time", deal: "won", wonAgo: [5, 20] }),
  ...repeat(3, { stage: "done", deal: "won", wonAgo: [40, 120] }),
];
if (SCENARIOS.length !== BUSINESSES.length) throw new Error("Every business needs exactly one scenario.");

const password = await hashPassword(PASSWORD);

await db.transaction(async (tx) => {
  if (existing?.n) {
    const { rows } = await tx.execute<{ tables: string }>(
      sql`select string_agg(format('%I.%I', schemaname, tablename), ', ') as tables from pg_tables where schemaname = 'public'`,
    );
    // BR-20 holds in the database as well. Only here, on data that was made up, is it lifted.
    await tx.execute(sql`alter table events disable trigger events_never_emptied`);
    await tx.execute(sql.raw(`truncate ${rows[0]?.tables}`));
    await tx.execute(sql`alter table events enable trigger events_never_emptied`);
  }

  const { departments, services, planRows, templates, requirements, reasons } = await fillLists(tx);
  const departmentId = (key: string | null) => departments.find((d) => d.key === key)?.id ?? null;
  const plans = PLANS.map((p) => ({ ...p, id: planRows.find((r) => r.key === p.key)?.id as string }));

  const email = (key: string) => `${key}@${env.COMPANY_EMAIL_DOMAIN}`;
  const users = await tx
    .insert(t.users)
    .values([
      ...TEAM.map((p) => ({
        name: p.name,
        email: email(p.key),
        emailVerified: true,
        status: "active" as const,
        level: p.level,
        departmentId: departmentId(p.department),
        approvedAt: ago(300),
        createdAt: ago(301),
        prefs: { tourDone: true },
      })),
      { name: "بسنت الغريب", email: email("new.employee"), emailVerified: true, createdAt: ago(0) },
      { name: "زياد مراد", email: "ziad.mourad@example.com", emailVerified: true, createdAt: ago(1) },
    ])
    .returning();
  await tx
    .insert(t.accounts)
    .values(users.map((u) => ({ userId: u.id, accountId: u.id, providerId: "credential", password })));
  const member = (key: string) => {
    const user = users.find((u) => u.email === email(key));
    if (!user) throw new Error(`No seat called ${key}`);
    return user;
  };
  await tx
    .insert(t.userFunctions)
    .values(TEAM.flatMap((p) => p.functions.map((f) => ({ userId: member(p.key).id, function: f }))));
  await tx.insert(t.invitations).values({
    email: email("invited"),
    name: "آية الحسيني",
    departmentId: departmentId("operations") as string,
    functions: ["operations"],
    invitedBy: member("gm").id,
    expiresAt: new Date(now + 5 * DAY),
  });
  await tx.insert(t.leaves).values([
    { userId: member("collections").id, startsOn: day(1), endsOn: day(-1), note: "ظرف عائلي" },
    { userId: member("sales2").id, startsOn: day(-6), endsOn: day(-9), substituteId: member("sales").id },
  ]);

  type Person = ReturnType<typeof member>;
  const story: (typeof t.events.$inferInsert)[] = [];
  const log = <K extends EventType>(customerId: string, type: K, data: EventData[K], actor: Person | null, at: Date) =>
    story.push({ customerId, type, data, actorId: actor?.id ?? null, at });

  for (const [i, scenario] of SCENARIOS.entries()) {
    const wonAgo = scenario.wonAgo ? between(...scenario.wonAgo) : null;
    const createdAgo = (wonAgo ?? 0) + (scenario.deal === "new" ? between(0, 4) : between(6, 30));
    const createdAt = ago(createdAgo);
    const fromWebsite = i % 3 === 0;
    const seller = member(pick(["sales", "sales2", "sales.manager"]));
    // Two brand-new website requests nobody has picked up yet.
    const unclaimed = scenario.deal === "new" && fromWebsite;

    const [customer] = await tx
      .insert(t.customers)
      .values({
        name: BUSINESSES[i] as string,
        stage: scenario.stage,
        source: fromWebsite ? "website" : pick(["referral", "social", "ads"]),
        createdBy: fromWebsite ? null : seller.id,
        createdAt,
        stageSince:
          wonAgo === null ? createdAt : ago(scenario.stage === "onboarding" ? wonAgo : Math.max(0, wonAgo - 4)),
      })
      .returning();
    if (!customer) throw new Error("Insert returned nothing.");
    const customerId = customer.id;
    log(customerId, "customer.created", { source: customer.source }, fromWebsite ? null : seller, createdAt);

    const service = pick(services);
    await tx.insert(t.customerServices).values({ customerId, serviceId: service.id });
    const places = [...PLACES].sort(() => random() - 0.5).slice(0, between(1, 4));
    const branches = await tx
      .insert(t.branches)
      .values(places.map(([name, city]) => ({ customerId, name: `فرع ${name}`, city })))
      .returning();
    await tx.insert(t.contacts).values(
      Array.from({ length: between(1, 2) }, (_, n) => ({
        customerId,
        name: `${pick(FIRST)} ${pick(LAST)}`,
        title: n ? "مسؤول التسويق" : "صاحب النشاط",
        phone: toE164(`01${pick(["0", "1", "2", "5"])}${String(between(0, 99_999_999)).padStart(8, "0")}`),
        isPrimary: n === 0,
      })),
    );
    if (fromWebsite) {
      await tx.insert(t.webLeads).values({
        customerId,
        payload: { service: service.name, branches: places.map(([name, city]) => ({ name, city })) },
        receivedAt: createdAt,
      });
    }

    const own = async (slot: (typeof t.ownerSlot.enumValues)[number], person: Person, at: Date) => {
      await tx.insert(t.customerOwners).values({ customerId, slot, userId: person.id, assignedAt: at });
      log(customerId, "customer.claimed", { slot }, person, at);
    };
    const later = (hours: number) => new Date(Math.min(now, createdAt.getTime() + hours * 3_600_000));
    if (!unclaimed) await own("sales", seller, later(1));

    const oneTime = scenario.stage === "one_time" || scenario.stage === "done";
    // Long enough that most subscriptions are still running, with a few already past their end.
    const plan = oneTime
      ? plans[4]
      : scenario.expired || scenario.ending
        ? plans[0]
        : wonAgo !== null && wonAgo > 60
          ? pick(plans.slice(2, 4))
          : pick(plans.slice(0, 4));
    if (!plan) throw new Error("No plan.");
    const value = plan.price * places.length * 100;
    const wonAt = wonAgo === null ? null : new Date(Math.max(ago(wonAgo).getTime(), later(2).getTime()));
    const lost = scenario.deal === "lost" ? pick(reasons) : null;
    const lastContactAt = scenario.deal === "new" ? null : (wonAt ?? ago(between(0, 5)));
    const [deal] = await tx
      .insert(t.deals)
      .values({
        customerId,
        column: scenario.deal,
        planId: scenario.deal === "new" ? null : plan.id,
        value: scenario.deal === "new" ? null : value,
        branchesCount: places.length,
        paidOn: wonAt && cairoDay(wonAt),
        lostReasonId: lost?.id,
        lastContactAt,
        needsFollowUp: scenario.deal === "follow_up" && i % 2 === 0,
        closedAt: wonAt ?? (lost ? lastContactAt : null),
        createdAt,
      })
      .returning();
    if (!deal) throw new Error("Insert returned nothing.");
    if (lastContactAt) {
      await tx.insert(t.activities).values([
        { customerId, dealId: deal.id, type: "call", body: pick(TALK), actorId: seller.id, at: later(3) },
        {
          customerId,
          dealId: deal.id,
          type: scenario.deal === "follow_up" ? "follow_up" : "offer_sent",
          body: pick(TALK),
          actorId: seller.id,
          at: lastContactAt,
        },
      ]);
    }
    if (lost && lastContactAt) log(customerId, "deal.lost", { reason: lost.name }, seller, lastContactAt);
    if (!wonAt || wonAgo === null) continue;
    // A few files still miss their receipt.
    if (i % 7) {
      const [receipt] = await tx
        .insert(t.files)
        .values({
          customerId,
          storageKey: await store(RECEIPT),
          name: "إيصال الدفع.png",
          mime: "image/png",
          size: RECEIPT.length,
          uploadedBy: seller.id,
          createdAt: wonAt,
        })
        .returning();
      await tx.update(t.deals).set({ receiptFileId: receipt?.id }).where(eq(t.deals.id, deal.id));
    }
    log(customerId, "deal.won", { value, plan: plan.name }, seller, wonAt);

    // Bigger deals are paid in parts, a month apart. The first part closes the deal.
    const parts = value >= 3_000_000 ? 3 : value >= 2_000_000 ? 2 : 1;
    const share = Math.floor(value / parts);
    for (let n = 0; n < parts; n++) {
      const dueAgo = wonAgo - n * 30;
      const amount = n === parts - 1 ? value - share * (parts - 1) : share;
      const received = n === 0 || (dueAgo > 0 && random() < 0.6);
      const receivedAt = n === 0 ? wonAt : new Date(Math.min(now, ago(dueAgo).getTime() + DAY));
      await tx.insert(t.instalments).values({
        dealId: deal.id,
        seq: n + 1,
        amount,
        dueOn: day(dueAgo),
        ...(received && {
          receivedAt,
          confirmedBy: member("collections").id,
          method: pick(["تحويل بنكي", "إنستاباي", "فودافون كاش"]),
        }),
        // Somebody already called about half of what is late.
        ...(!received && dueAgo > 0 && i % 2 && { remindedAt: ago(2), remindedBy: member("collections").id }),
      });
      if (received) log(customerId, "payment.confirmed", { amount }, member("collections"), receivedAt);
    }

    if (plan.months !== null) {
      const paidOn = cairoDay(wonAt);
      const dates = subscriptionDates(paidOn, plan.months);
      const started = dates.startsOn <= cairoDay();
      const lockedAt = new Date(`${dates.startsOn}T00:05:00+02:00`);
      await tx.insert(t.subscriptions).values({
        customerId,
        planId: plan.id,
        value,
        paidOn,
        createdAt: wonAt,
        ...(started && { ...dates, lockedAt }),
        ...(scenario.ending &&
          scenario.ending !== "none" && {
            renewal: scenario.ending,
            renewalNote: scenario.ending === "refused" ? "هيدير الملف بنفسه" : "موافق، ومستني أول الشهر",
            renewalAt: ago(1),
          }),
      });
      if (started) log(customerId, "subscription.started", dates, null, lockedAt);
    }

    const finished = !scenario.onboarding;
    const readyAt = new Date(Math.min(now, wonAt.getTime() + 4 * DAY));
    const [onboarding] = await tx
      .insert(t.onboardings)
      .values({
        customerId,
        column: scenario.onboarding ?? "complete",
        waitingFor: scenario.onboarding === "awaiting_customer" ? "صور الفروع" : null,
        completedAt: finished ? readyAt : null,
        createdAt: wonAt,
      })
      .returning();
    if (!onboarding) throw new Error("Insert returned nothing.");
    const clerk = member("onboarding");
    await tx.insert(t.onboardingRequirements).values(
      requirements
        .flatMap<{ r: (typeof requirements)[number]; branchId: string | null }>((r) =>
          r.perBranch ? branches.map((b) => ({ r, branchId: b.id })) : [{ r, branchId: null }],
        )
        .map(({ r, branchId }) => {
          // The photos are what "awaiting customer" is waiting for.
          const received =
            finished ||
            (scenario.onboarding !== "awaiting_pickup" &&
              !(r.perBranch && scenario.onboarding === "awaiting_customer") &&
              random() < 0.6);
          return {
            onboardingId: onboarding.id,
            templateId: r.id,
            branchId,
            label: r.name,
            ...(received && { receivedAt: readyAt, receivedBy: clerk.id }),
          };
        }),
    );
    if (scenario.onboarding === "awaiting_pickup") continue;
    await own("onboarding", clerk, wonAt);
    if (!finished) continue;
    log(customerId, "onboarding.completed", {}, clerk, readyAt);

    if (plan.months !== null) {
      const manager = member(pick(["accounts", "relationship.manager"]));
      // Every fourth customer in operations has nobody yet to speak for it.
      if (scenario.stage !== "operations" || i % 4 !== 1) await own("account_manager", manager, readyAt);
    }

    // Every fourth customer in operations is still waiting for someone to take it.
    if (scenario.expired || (scenario.stage === "operations" && i % 4 === 0)) continue;
    const operator = member(pick(["operations", "technical", "operations.manager"]));
    await own("operations", operator, readyAt);
    const allDone = scenario.stage === "done";
    await tx.insert(t.tasks).values(
      templates.slice(0, between(2, 5)).map((template) => {
        const dueAgo = allDone ? between(5, 30) : between(-6, 6);
        const done = allDone || (dueAgo > 0 && random() < 0.7);
        return {
          customerId,
          branchId: pick(branches).id,
          templateId: template.id,
          title: template.name,
          assigneeId: operator.id,
          dueOn: day(dueAgo),
          createdBy: operator.id,
          createdAt: readyAt,
          ...(done && { doneAt: new Date(Math.max(readyAt.getTime(), now - dueAgo * DAY)), doneBy: operator.id }),
        };
      }),
    );
    if (i % 5 === 0) {
      const claimed = i % 2 === 0;
      const technician = member("technical");
      await tx.insert(t.issues).values({
        customerId,
        type: pick(["suspension", "verification", "duplicate"]),
        title: pick(["الملف اتعلّق فجأة", "كود التوثيق ما وصلش", "فيه ملف مكرر لنفس الفرع"]),
        status: claimed ? "in_progress" : "open",
        specialistId: claimed ? technician.id : null,
        raisedBy: operator.id,
        createdAt: ago(between(0, 2)),
      });
      if (claimed) await own("technical", technician, ago(0));
    }
    if (i % 5 === 1) {
      const technician = member("technical");
      const title = "طلب توثيق اترفض";
      const solvedAt = ago(between(0, 3));
      await tx.insert(t.issues).values({
        customerId,
        type: "verification",
        title,
        status: "solved",
        specialistId: technician.id,
        raisedBy: operator.id,
        createdAt: new Date(solvedAt.getTime() - 2 * DAY),
        solvedAt,
      });
      log(customerId, "issue.solved", { title }, technician, solvedAt);
    }
  }
  await tx.insert(t.events).values(story.sort((a, b) => Number(a.at) - Number(b.at)));
});

// The jobs of the worker, so that the screens they fill are not empty on the first day.
await openReports(monthOf(cairoDay()));
await alertRenewals();
const reports = await db.query.monthlyReports.findMany({ orderBy: (r, { asc }) => asc(r.customerId) });
const written = {
  performance: "الظهور في البحث زاد 18% عن الشهر اللي قبله، والمكالمات وصلت 64 مكالمة.",
  workDone: "نشرنا 4 بوستات، ورديّنا على 23 تقييم، وحدّثنا صور فرعين.",
  recommendations: "نجمع تقييمات أكتر من عملاء الفرع الجديد.",
};
for (const [i, { id, customerId }] of reports.entries()) {
  const status = (["not_started", "ready", "sent", "not_started", "in_review"] as const)[i % 5];
  if (!status || status === "not_started") continue;
  const owners = await db.query.customerOwners.findMany({ where: (o) => eq(o.customerId, customerId) });
  const by = (slot: string) => owners.find((o) => o.slot === slot)?.userId;
  await db
    .update(t.monthlyReports)
    .set({
      ...written,
      status,
      writtenBy: by("operations"),
      ...(status !== "ready" && { reviewedBy: by("account_manager") }),
      ...(status === "sent" && { sentAt: ago(1) }),
    })
    .where(eq(t.monthlyReports.id, id));
}

await talk();
await history();

/**
 * Customers from before, so that a year has renewals and goodbyes in it. Written after everything else and without
 * `random()`, so the customers above stay exactly as they were.
 */
async function history() {
  const team = await db.query.users.findMany();
  const who = (key: string) => team.find((u) => u.email === `${key}@${env.COMPANY_EMAIL_DOMAIN}`)?.id as string;
  const planRows = await db.query.plans.findMany();
  const [service] = await db.query.services.findMany({ limit: 1 });
  const old = [
    { name: "معمل الشروق للتحاليل", plan: "quarterly", paidAgo: 300, terms: 3, note: "هيوفّر المصاريف السنة دي" },
    { name: "كافيه الركن الهادي", plan: "monthly", paidAgo: 240, terms: 5, note: "قفل الفرع" },
    { name: "مطعم السرايا", plan: "quarterly", paidAgo: 262, terms: 1, note: "ما شافش فرق في المكالمات" },
    { name: "مركز نور للعيون", plan: "semi_annual", paidAgo: 325, terms: 2, note: null },
    { name: "جيم باور هاوس", plan: "quarterly", paidAgo: 200, terms: 3, note: null },
  ];
  for (const [i, { name, plan: key, paidAgo, terms, note }] of old.entries()) {
    const price = PLANS.find((p) => p.key === key);
    const plan = planRows.find((p) => p.key === key);
    if (!price || !plan?.months || !service) throw new Error("No plan.");
    const left = note !== null;
    const wonAt = ago(paidAgo);
    const createdAt = ago(paidAgo + 9 + i);
    const [customer] = await db
      .insert(t.customers)
      .values({
        name,
        stage: left ? "done" : "subscription",
        source: "referral",
        createdAt,
        stageSince: ago(paidAgo - 14),
      })
      .returning();
    if (!customer) throw new Error("Insert returned nothing.");
    const customerId = customer.id;
    const seller = who("sales.manager");
    const account = who("relationship.manager");
    const story: (typeof t.events.$inferInsert)[] = [
      { customerId, type: "customer.created", data: { source: "referral" }, actorId: seller, at: createdAt },
      { customerId, type: "deal.won", data: { value: price.price * 100, plan: plan.name }, actorId: seller, at: wonAt },
      { customerId, type: "onboarding.completed", data: {}, actorId: who("onboarding"), at: ago(paidAgo - 5) },
    ];
    await db.insert(t.customerServices).values({ customerId, serviceId: service.id });
    await db.insert(t.branches).values({ customerId, name: "الفرع الرئيسي", city: "القاهرة" });
    await db.insert(t.contacts).values({
      customerId,
      name: "إدارة المكان",
      title: "صاحب النشاط",
      phone: toE164(`0100000100${i}`),
      isPrimary: true,
    });
    await db
      .insert(t.customerOwners)
      .values([
        { customerId, slot: "sales", userId: seller, assignedAt: createdAt },
        { customerId, slot: "account_manager", userId: account, assignedAt: ago(paidAgo - 5) },
        ...(left ? [] : [{ customerId, slot: "operations" as const, userId: who("operations.manager") }]),
      ]);
    await db
      .insert(t.onboardings)
      .values({ customerId, column: "complete", createdAt: wonAt, completedAt: ago(paidAgo - 5) });
    let dates = subscriptionDates(cairoDay(wonAt), plan.months);
    for (let n = 0; n < terms; n++) {
      const last = n === terms - 1;
      // Everybody who stayed paid three days before the end.
      const paidAt = n ? new Date(Date.parse(addDays(dates.endsOn, -3)) + 10 * 3_600_000) : wonAt;
      if (n) dates = renewalDates(dates.endsOn, cairoDay(paidAt), plan.months);
      const value = price.price * 100;
      const [receipt] = await db
        .insert(t.files)
        .values({
          customerId,
          storageKey: await store(RECEIPT),
          name: "إيصال الدفع.png",
          mime: "image/png",
          size: RECEIPT.length,
          uploadedBy: n ? account : seller,
          createdAt: paidAt,
        })
        .returning();
      const [deal] = await db
        .insert(t.deals)
        .values({
          customerId,
          column: "won",
          planId: plan.id,
          value,
          branchesCount: 1,
          receiptFileId: receipt?.id,
          paidOn: cairoDay(paidAt),
          lastContactAt: paidAt,
          closedAt: paidAt,
          createdAt: n ? paidAt : createdAt,
          isRenewal: n > 0,
        })
        .returning();
      if (!deal) throw new Error("Insert returned nothing.");
      await db.insert(t.instalments).values({
        dealId: deal.id,
        seq: 1,
        amount: value,
        dueOn: cairoDay(paidAt),
        receivedAt: paidAt,
        confirmedBy: who("collections"),
        method: "تحويل بنكي",
      });
      await db.insert(t.subscriptions).values({
        customerId,
        planId: plan.id,
        value,
        paidOn: cairoDay(paidAt),
        ...dates,
        lockedAt: paidAt,
        createdAt: paidAt,
        ...(!last && { renewal: "renewed" as const, renewalAt: paidAt }),
        ...(last && left && { renewal: "refused" as const, renewalNote: note, renewalAt: paidAt }),
      });
      if (n)
        story.push({
          customerId,
          type: "renewal.done",
          data: { plan: plan.name, value, ...dates },
          actorId: account,
          at: paidAt,
        });
    }
    if (left) {
      const over = new Date(Date.parse(addDays(dates.endsOn, 1)) + 3_600_000);
      story.push(
        {
          customerId,
          type: "renewal.refused",
          data: { reason: note },
          actorId: account,
          at: new Date(over.getTime() - 5 * DAY),
        },
        { customerId, type: "subscription.ended", data: {}, actorId: null, at: over },
      );
      await db.update(t.customers).set({ stageSince: over }).where(eq(t.customers.id, customerId));
    }
    await db.insert(t.events).values(story);
  }
}

/** Rooms of customers opened by themselves, in a trigger. This fills a few, plus what waits in the bell. */
async function talk() {
  const team = await db.query.users.findMany();
  const who = (key: string) => {
    const user = team.find((u) => u.email === `${key}@${env.COMPANY_EMAIL_DOMAIN}`);
    if (!user) throw new Error(`No seat called ${key}`);
    return user;
  };
  const minutes = (n: number) => new Date(now - n * 60_000);
  const say = async (roomId: string, author: string, body: string, minutesAgo: number, call?: string) => {
    const authorId = who(author).id;
    const [message] = await db
      .insert(t.messages)
      .values({ roomId, authorId, body, createdAt: minutes(minutesAgo) })
      .returning();
    if (!message) throw new Error("Insert returned nothing.");
    if (call) {
      await db.insert(t.messageMentions).values({ messageId: message.id, userId: who(call).id });
      await db.insert(t.notifications).values({
        userId: who(call).id,
        type: "chat.mention",
        data: { by: who(author).name, roomId, messageId: message.id, text: body } satisfies NoticeData["chat.mention"],
        createdAt: minutes(minutesAgo),
      });
    }
    return message.id;
  };
  const room = async (values: typeof t.rooms.$inferInsert, members: string[]) => {
    const [made] = await db.insert(t.rooms).values(values).returning();
    if (!made) throw new Error("Insert returned nothing.");
    await db
      .insert(t.roomMembers)
      .values(members.map((m) => ({ roomId: made.id, userId: who(m).id, lastReadAt: minutes(180) })));
    return made.id;
  };

  // The migration opened it. Wiping the database took it away.
  await db.insert(t.rooms).values({ kind: "announcements" }).onConflictDoNothing();
  const news = (await db.query.rooms.findFirst({ where: eq(t.rooms.kind, "announcements") }))?.id as string;
  const holiday = await say(
    news,
    "gm",
    "إجازة رأس السنة يوم الخميس. اللي عنده تجديد أو تسليم في اليوم ده يخلّصه قبلها.",
    26 * 60,
  );
  await db
    .insert(t.announcementAcks)
    .values(
      ["sales.manager", "accounts", "operations.manager"].map((k) => ({ messageId: holiday, userId: who(k).id })),
    );

  // Customers that both the account manager and the operations employee of the demo work on.
  const shared = await db
    .select({ id: t.customers.id, name: t.customers.name })
    .from(t.customers)
    .innerJoin(t.rooms, eq(t.rooms.customerId, t.customers.id))
    .where(
      and(
        ...["accounts", "operations"].map((k) =>
          inArray(
            t.customers.id,
            db
              .select({ id: t.customerOwners.customerId })
              .from(t.customerOwners)
              .where(eq(t.customerOwners.userId, who(k).id)),
          ),
        ),
      ),
    )
    .orderBy(t.customers.name);
  const [first, second] = shared;
  if (!first || !second) throw new Error("The demo needs two customers shared by accounts and operations.");
  const roomOf = async (customerId: string) => {
    const [found] = await db.select().from(t.rooms).where(eq(t.rooms.customerId, customerId));
    if (!found) throw new Error("The customer has no room.");
    await db
      .update(t.roomMembers)
      .set({ lastReadAt: minutes(100) })
      .where(eq(t.roomMembers.roomId, found.id));
    return found.id;
  };
  const one = await roomOf(first.id);
  await say(one, "accounts", "العميل بعت صور الفرع الجديد وعايزها تنزل قبل الجمعة.", 2 * 24 * 60);
  await say(one, "operations", "وصلت. هرفعها النهارده وأقولك.", 2 * 24 * 60 - 12);
  await say(one, "operations", "اتنشرت كلها، ناقص بس صورة الواجهة.", 95);
  await say(
    one,
    "accounts",
    `@${who("operations").name} تمام، كلّمته وهيبعت صورة الواجهة بكرة الصبح.`,
    40,
    "operations",
  );
  const two = await roomOf(second.id);
  await say(two, "operations", "التقييمات زادت 14 تقييم الشهر ده. ممكن نذكرها في التقرير.", 70);

  const managers = await room({ kind: "group", name: "مديرين الأقسام", createdBy: who("gm").id }, [
    "gm",
    "sales.manager",
    "relationship.manager",
    "operations.manager",
  ]);
  await say(managers, "gm", "محتاج من كل قسم أهم 3 حاجات واقفة قبل اجتماع الأحد.", 150);
  await say(managers, "operations.manager", "هبعتهم النهارده بالليل.", 120);
  const pair = [who("accounts").id, who("operations").id].sort().join(":");
  const direct = await room({ kind: "direct", directKey: pair, createdBy: who("accounts").id }, [
    "accounts",
    "operations",
  ]);
  await say(direct, "accounts", "فاضية عشر دقايق نراجع تقارير الشهر سوا؟", 25);

  await db.insert(t.employeeNotes).values([
    {
      customerId: second.id,
      fromUserId: who("relationship.manager").id,
      toUserId: who("accounts").id,
      kind: "question",
      body: "العميل راضي عن الشغل؟ التجديد قرّب.",
      createdAt: minutes(55),
    },
    {
      customerId: first.id,
      fromUserId: who("operations.manager").id,
      toUserId: who("operations").id,
      kind: "task",
      body: "راجعي مواعيد العمل على الملف، فيه تقييم بيقول إنها غلط.",
      createdAt: minutes(85),
    },
  ]);
  await db.insert(t.reminders).values([
    { userId: who("accounts").id, customerId: first.id, note: "أتأكد إن صورة الواجهة وصلت", remindAt: minutes(15) },
    { userId: who("accounts").id, customerId: second.id, note: "أفتح معاه موضوع التجديد", remindAt: ago(-3) },
  ]);
  // Two weeks of coming and going. One evening somebody forgot to leave.
  const at = (dayAgo: number, minute: number) => new Date(startOf(day(dayAgo)).getTime() + minute * 60_000);
  for (const [i, seat] of TEAM.filter((s) => s.level !== "gm").entries()) {
    const id = who(seat.key).id;
    for (let back = 14; back >= 1; back--) {
      const weekday = new Date(day(back)).getUTCDay();
      if (weekday > 4 || (seat.key === "collections" && back === 1)) continue;
      const late = (i * 7 + back * 5) % 35;
      const early = (i * 11 + back * 17) % 55;
      const forgot = seat.key === "technical" && back === 1;
      await db.insert(t.shifts).values([
        { userId: id, startedAt: at(back, 9 * 60 + late), endedAt: at(back, 13 * 60 + late / 2) },
        { userId: id, startedAt: at(back, 13 * 60 + 50), endedAt: at(back, 17 * 60 + 25 - early), forgotten: forgot },
      ]);
    }
  }
  for (const [n, key] of ["operations", "accounts"].entries()) {
    for (const [k, customer] of shared.slice(0, 4).entries()) {
      const startedAt = at(1 + ((k + n) % 3), 10 * 60 + k * 45);
      const endedAt = new Date(startedAt.getTime() + (25 + k * 12 + n * 9) * 60_000);
      await db.insert(t.timeEntries).values({ userId: who(key).id, customerId: customer.id, startedAt, endedAt });
    }
  }
  await db
    .update(t.users)
    .set({ presence: "busy" })
    .where(eq(t.users.id, who("operations.manager").id));
}

console.log(`Seeded ${await db.$count(t.customers)} customers. Password for every account: ${PASSWORD}\n`);
console.table(
  TEAM.map((p) => ({
    email: `${p.key}@${env.COMPANY_EMAIL_DOMAIN}`,
    name: p.name,
    level: p.level,
    department: p.department ?? "-",
  })),
);
await pool.end();
