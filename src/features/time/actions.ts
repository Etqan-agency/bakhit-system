"use server";
import { z } from "zod";
import { change } from "@/server/change";
import { correctShift, endShift, removeShift, startShift, startTimer, stopTimer } from "@/server/domain/time";

export const start = change(z.null(), startShift);
export const end = change(z.null(), endShift);
export const time = change(z.object({ customerId: z.uuid(), taskId: z.uuid().nullable() }), startTimer);
export const stopTiming = change(z.null(), stopTimer);

const reason = z.string().trim().min(3, "اكتب السبب.").max(200);
const clock = z.string().regex(/^\d{2}:\d{2}$/, "اختار الساعة.");
export const correct = change(
  z.object({
    userId: z.uuid(),
    shiftId: z.uuid().nullable(),
    day: z.iso.date("اختار اليوم."),
    from: clock,
    to: clock,
    reason,
  }),
  correctShift,
);
export const remove = change(z.object({ shiftId: z.uuid(), reason }), removeShift);
