"use server";
import { z } from "zod";
import { PICK_LIMIT, searchText } from "@/lib/customer-query";
import { ACTIVITY, SLOT, SOURCE } from "@/lib/labels";
import { toE164 } from "@/lib/phone";
import { action } from "@/server/action";
import { change, refresh } from "@/server/change";
import {
  customerFile,
  customerStory,
  logUpdate,
  removeBranch,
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

export const quickView = action(customerId, async (actor, id) => {
  const file = await customerFile(actor, id);
  return file && { file, story: await customerStory(id, 4) };
});
export const search = action(searchText, searchCustomers);

export const create = action(
  z.object({
    name: name("اسم العميل"),
    source: z.enum(keys(SOURCE), "اختار العميل جه منين."),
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
    customerIds: z.array(customerId).min(1).max(PICK_LIMIT),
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
    was: z
      .object({
        name: z.string(),
        title: z.string().nullable(),
        phone: z.string().nullable(),
        email: z.string().nullable(),
        isPrimary: z.boolean(),
      })
      .optional(),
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
    was: z.object({ name: z.string(), city: z.string().nullable(), mapsUrl: z.string().nullable() }).optional(),
  }),
  saveBranch,
);
export const dropBranch = change(z.object({ customerId, id: z.uuid() }), removeBranch);
export const setService = change(z.object({ customerId, serviceId: z.uuid(), on: z.boolean() }), toggleService);
export const keepView = change(
  z.object({ name: z.string().trim().min(1, "اكتب اسم للعرض.").max(40), query: z.string().startsWith("?").max(600) }),
  saveView,
);
export const dropView = change(z.uuid(), removeView);
