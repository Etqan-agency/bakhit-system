"use server";
import { z } from "zod";
import { action } from "@/server/action";
import { change, refresh } from "@/server/change";
import { customerFile } from "@/server/domain/customer-file";
import {
  addRequirement,
  checklist,
  completeOnboarding,
  dropRequirement,
  receiveRequirement,
  resumeOnboarding,
  waitForCustomer,
} from "@/server/domain/onboarding";
import { changeOffer, correctDeal, followUp, loseDeal } from "@/server/domain/sales";
import { pounds, termsSchema } from "./schema";

const customerId = z.uuid();
const requirement = z.object({ customerId, id: z.uuid() });

export const startFollowUp = change(customerId, followUp);
export const lose = change(
  z.object({
    customerId,
    reasonId: z.uuid("اختار سبب الخسارة."),
    note: z
      .string()
      .trim()
      .max(500)
      .transform((v) => v || null),
  }),
  loseDeal,
);
export const offer = change(
  z.object({
    customerId,
    planId: z.union([z.literal("").transform(() => null), z.uuid()]),
    value: z.union([z.literal("").transform(() => null), pounds]),
  }),
  changeOffer,
);
export const correct = change(termsSchema.extend({ customerId }), correctDeal);

export const openChecklist = action(customerId, async (actor, id) => {
  const file = await customerFile(actor, id);
  return file && { file, requirements: await checklist(id) };
});
export const wait = change(
  z.object({ customerId, waitingFor: z.string().trim().min(2, "اكتب مستنيين إيه من العميل.").max(300) }),
  waitForCustomer,
);
export const resume = change(customerId, resumeOnboarding);
export const complete = action(customerId, async (actor, id) => {
  const stage = await completeOnboarding(actor, id);
  refresh();
  return stage;
});
export const receive = change(requirement.extend({ received: z.boolean() }), receiveRequirement);
export const drop = change(requirement, dropRequirement);
export const ask = change(
  z.object({
    customerId,
    branchId: z.union([z.literal("").transform(() => null), z.uuid()]),
    label: z.string().trim().min(2, "اكتب المطلوب.").max(200),
  }),
  addRequirement,
);
