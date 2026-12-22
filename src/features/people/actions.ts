"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { FUNCTION, type JobFunction } from "@/lib/labels";
import { action } from "@/server/action";
import { approveApplicant, rejectApplicant } from "@/server/domain/people";

const approval = z.object({
  userId: z.uuid(),
  departmentId: z.uuid("اختار القسم."),
  functions: z
    .array(z.enum(Object.keys(FUNCTION) as [JobFunction, ...JobFunction[]]))
    .min(1, "اختار وظيفة واحدة على الأقل."),
});

export const approve = action(approval, async (actor, input) => {
  await approveApplicant(actor, input);
  revalidatePath("/team/members");
});

export const reject = action(z.object({ userId: z.uuid() }), async (actor, { userId }) => {
  await rejectApplicant(actor, userId);
  revalidatePath("/team/members");
});
