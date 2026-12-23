"use server";
import { z } from "zod";
import { addDays, cairoDay, startOf } from "@/lib/dates";
import { SLOT, type Slot } from "@/lib/labels";
import { snoozeUntil } from "@/lib/needs";
import { notNow } from "@/lib/work";
import { action } from "@/server/action";
import { change, refresh } from "@/server/change";
import { MORNING } from "@/server/domain/day";
import { snooze } from "@/server/domain/needs";
import { setPrefs } from "@/server/domain/people";
import { applyShares, proposeShares } from "@/server/domain/share";
import { nudge as sendNudge, workOf } from "@/server/domain/team";

const slot = z.enum(Object.keys(SLOT) as [Slot, ...Slot[]]);

export const propose = action(z.union([z.object({ slot }), z.object({ userId: z.uuid() })]), proposeShares);
/** Answers with how many really moved */
export const share = action(
  z
    .array(z.object({ customerId: z.uuid(), slot, from: z.uuid().nullable(), userId: z.uuid() }))
    .min(1, "اختار موظف لعميل واحد على الأقل.")
    .max(500),
  async (actor, list) => {
    const moved = await applyShares(actor, list);
    refresh();
    return moved;
  },
);
export const work = action(z.uuid(), workOf);
export const nudge = change(
  z.object({
    userId: z.uuid(),
    text: z
      .string()
      .trim()
      .max(140)
      .transform((v) => v || null),
  }),
  sendNudge,
);

/** "غير مفيدة": the card moves on to the next thing for the rest of the day. */
export const skip = change(z.string().regex(/^[a-z]+:[0-9a-z_-]{1,40}$/), (actor, key) =>
  snooze(actor, { key: notNow(key), until: snoozeUntil("tomorrow") }),
);
/** From midnight, not from nine: some start before that. */
export const hideMorning = change(z.null(), (actor) =>
  snooze(actor, { key: MORNING, until: startOf(addDays(cairoDay(), 1)) }),
);
export const prefs = change(
  z.object({
    morningSummary: z.boolean().optional(),
    tourDone: z.boolean().optional(),
    pushAnytime: z.boolean().optional(),
  }),
  setPrefs,
);
