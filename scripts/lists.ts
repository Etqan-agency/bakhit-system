/** The lists a new company starts with. From then on they are edited in "إعدادات السيستم". */
import type { Tx } from "../src/server/db";
import * as t from "../src/server/db/schema";

const DEPARTMENTS = [
  { key: "sales", name: "المبيعات", sort: 1 },
  { key: "relationship", name: "علاقات العملاء", sort: 2 },
  { key: "operations", name: "التشغيل", sort: 3 },
];
const SERVICES = [
  ["profile_management", "إدارة الحساب والسمعة"],
  ["verification", "توثيق وإثبات ملكية"],
  ["reinstatement", "فك تعليق وحظر"],
  ["profile_setup", "تأسيس ملف جديد"],
  ["ownership_recovery", "استعادة ملكية"],
] as const;
/** The prices are only used by the made-up data */
export const PLANS = [
  { key: "monthly", name: "شهري", months: 1, price: 4_500 },
  { key: "quarterly", name: "ربع سنوي", months: 3, price: 12_000 },
  { key: "semi_annual", name: "نص سنوي", months: 6, price: 21_600 },
  { key: "annual", name: "سنوي", months: 12, price: 38_400 },
  { key: "one_time", name: "خدمة لمرة واحدة", months: null, price: 6_000 },
] as const;
const TASKS = [
  "تحديث بيانات النشاط",
  "نشر بوست الأسبوع",
  "الرد على التقييمات",
  "رفع صور جديدة",
  "مراجعة الكلمات المفتاحية",
];
const REQUIREMENTS = [
  { name: "صلاحية الدخول على الحساب", perBranch: false },
  { name: "اللوجو بجودة عالية", perBranch: false },
  { name: "السجل التجاري أو البطاقة الضريبية", perBranch: false },
  { name: "صور الفرع من بره وجوه", perBranch: true },
  { name: "مواعيد العمل ورقم التليفون", perBranch: true },
];
const LOST_REASONS = ["السعر", "اختار منافس", "مش محتاج الخدمة دلوقتي", "ما بيردش", "سبب تاني"];

export async function fillLists(tx: Tx) {
  const departments = await tx.insert(t.departments).values(DEPARTMENTS).returning();
  const services = await tx
    .insert(t.services)
    .values(SERVICES.map(([key, name], sort) => ({ key, name, sort })))
    .returning();
  const planRows = await tx
    .insert(t.plans)
    .values(PLANS.map(({ key, name, months }, sort) => ({ key, name, months, sort })))
    .returning();
  const templates = await tx
    .insert(t.taskTemplates)
    .values(TASKS.map((name, sort) => ({ name, sort })))
    .returning();
  const requirements = await tx
    .insert(t.requirementTemplates)
    .values(REQUIREMENTS.map((r, sort) => ({ ...r, sort })))
    .returning();
  const reasons = await tx
    .insert(t.lostReasons)
    .values(LOST_REASONS.map((name, sort) => ({ name, sort })))
    .returning();
  return { departments, services, planRows, templates, requirements, reasons };
}
