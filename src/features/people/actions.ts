"use server";
import { z } from "zod";
import { FUNCTION, type JobFunction, LEVEL, type Level } from "@/lib/labels";
import { action } from "@/server/action";
import { change, refresh } from "@/server/change";
import { addLeave, cancelLeave } from "@/server/domain/leaves";
import {
  approveApplicant,
  disableMember,
  enableMember,
  rejectApplicant,
  resendInvitation,
  revokeInvitation,
  invite as sendInvite,
  updateMember,
} from "@/server/domain/people";
import { resetTwoFactor } from "@/server/domain/security";

const functions = z.array(z.enum(Object.keys(FUNCTION) as [JobFunction, ...JobFunction[]]));
const atLeastOne = functions.min(1, "اختار وظيفة واحدة على الأقل.");
const departmentId = z.uuid("اختار القسم.");
const day = z.iso.date("اختار اليوم.");
const optional = z
  .string()
  .trim()
  .max(200)
  .transform((v) => v || null);

export const approve = change(z.object({ userId: z.uuid(), departmentId, functions: atLeastOne }), approveApplicant);
export const reject = change(z.uuid(), rejectApplicant);

export const update = change(
  z.object({
    userId: z.uuid(),
    level: z.enum(Object.keys(LEVEL) as [Level, ...Level[]]),
    departmentId: departmentId.nullable(),
    // A viewer or a manager may have none
    functions,
  }),
  updateMember,
);
export const disable = change(z.uuid(), disableMember);
export const enable = change(z.uuid(), enableMember);
export const forgetPhone = change(z.uuid(), resetTwoFactor);

/** Both answer whether the letter really left: the invitation stands either way. */
export const invite = action(
  z.object({
    name: z.string().trim().min(3, "اكتب الاسم بالكامل.").max(80),
    email: z.email("البريد ده مش مظبوط.").trim(),
    departmentId,
    functions: atLeastOne,
  }),
  async (actor, input) => {
    const result = await sendInvite(actor, input);
    refresh();
    return result;
  },
);
export const resend = action(z.uuid(), async (actor, id) => {
  const result = await resendInvitation(actor, id);
  refresh();
  return result;
});
export const revoke = change(z.uuid(), revokeInvitation);

export const giveLeave = change(
  z.object({
    userId: z.uuid("اختار الموظف."),
    startsOn: day,
    endsOn: day,
    substituteId: z.union([z.uuid(), z.literal("").transform(() => null)]),
    note: optional,
  }),
  addLeave,
);
export const endLeave = change(z.uuid(), cancelLeave);
