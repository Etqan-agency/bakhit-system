"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ACTIVITY, SLOT, SOURCE } from "@/lib/labels";
import { toE164 } from "@/lib/phone";
import { action } from "@/server/action";
import {
  addNote,
  customerFile,
  customerStory,
  finishNote,
  logUpdate,
  removeContact,
  renameCustomer,
  saveBranch,
  saveContact,
  toggleService,
} from "@/server/domain/customer-file";
import { assignCustomers, claimSlot, createCustomer, searchCustomers } from "@/server/domain/customers";
import { removeView, saveView } from "@/server/domain/views";

const keys = <K extends string>(of: Record<K, unknown>) => Object.keys(of) as [K, ...K[]];
const customerId = z.uuid();
const name = (what: string) => z.string().trim().min(2, `اكتب ${what}.`).max(120, `${what} طويل زيادة.`);
const optional = z
  .string()
  .trim()
  .max(200)
  .transform((v) => v || null);
const phone = z.string().transform((value, ctx) => {
  const e164 = toE164(value);
  if (e164) return e164;
  ctx.addIssue({ code: "custom", message: "رقم الموبايل مش مظبوط. اكتبه زي 01012345678." });
  return z.NEVER;
});
const refresh = () => revalidatePath("/customers", "layout");

/** Saves, then refreshes whatever customer screen is open. */
const change = <S extends z.ZodType>(
  schema: S,
  run: (...args: Parameters<Parameters<typeof action<S, void>>[1]>) => Promise<unknown>,
) =>
  action(schema, async (actor, input) => {
    await run(actor, input);
    refresh();
  });

export const quickView = action(customerId, async (actor, id) => {
  const file = await customerFile(actor, id);
  return file && { file, story: await customerStory(id, 4) };
});
export const search = action(z.string().max(100), searchCustomers);

export const create = action(
  z.object({
    name: name("اسم العميل"),
    source: z.enum(keys(SOURCE)),
    contactName: name("اسم جهة الاتصال"),
    phone,
    serviceIds: z.array(z.uuid()),
    ownerId: z.uuid().optional(),
    samePhone: z.boolean().optional(),
  }),
  async (actor, input) => {
    const created = await createCustomer(actor, input);
    if (created.id) refresh();
    return created;
  },
);
export const assign = change(
  z.object({
    customerIds: z.array(customerId).min(1).max(200),
    userId: z.uuid("اختار الموظف."),
    slot: z.enum(keys(SLOT)).optional(),
  }),
  assignCustomers,
);
export const claim = change(z.object({ customerId, slot: z.enum(keys(SLOT)) }), claimSlot);
export const rename = change(z.object({ customerId, name: name("اسم العميل") }), renameCustomer);
export const addUpdate = change(
  z.object({ customerId, type: z.enum(keys(ACTIVITY)), body: z.string().trim().min(2, "اكتب حصل إيه.").max(2000) }),
  logUpdate,
);
export const putContact = change(
  z.object({
    customerId,
    id: z.uuid().optional(),
    name: name("الاسم"),
    title: optional,
    phone: z.union([z.literal("").transform(() => null), phone]),
    email: z.union([z.literal("").transform(() => null), z.email("البريد مش مكتوب صح.")]),
    isPrimary: z.boolean(),
  }),
  saveContact,
);
export const dropContact = change(z.object({ customerId, id: z.uuid() }), removeContact);
export const putBranch = change(
  z.object({
    customerId,
    id: z.uuid().optional(),
    name: name("اسم الفرع"),
    city: optional,
    mapsUrl: z.union([
      z.literal("").transform(() => null),
      z.url({ protocol: /^https$/, message: "لينك الخريطة لازم يبدأ بـ https." }),
    ]),
  }),
  saveBranch,
);
export const setService = change(z.object({ customerId, serviceId: z.uuid(), on: z.boolean() }), toggleService);
export const note = change(
  z.object({
    customerId,
    toUserId: z.uuid("اختار المسؤول."),
    body: z.string().trim().min(2, "اكتب الملاحظة.").max(1000),
  }),
  addNote,
);
export const doneNote = action(z.uuid(), async (actor, id) => {
  await finishNote(actor, id);
  revalidatePath("/board");
});
export const keepView = change(
  z.object({ name: z.string().trim().min(1, "اكتب اسم للعرض.").max(40), query: z.string().startsWith("?").max(600) }),
  saveView,
);
export const dropView = change(z.uuid(), removeView);
