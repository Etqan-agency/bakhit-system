"use server";
import { z } from "zod";
import { action } from "@/server/action";
import { change } from "@/server/change";
import { readReport, returnReport, reviewReport, writeReport } from "@/server/domain/reports";
import { followUpRenewal, makeException, refuseRenewal } from "@/server/domain/subscriptions";

const customerId = z.uuid();
const line = (problem: string) => z.string().trim().min(3, problem).max(500);
const day = z.iso.date("راجع التاريخ.");

export const followUp = change(z.object({ customerId, note: line("اكتب العميل قال إيه.") }), followUpRenewal);
export const refuse = change(z.object({ customerId, reason: line("اكتب سبب الرفض.") }), refuseRenewal);
export const except = change(
  z.object({ customerId, startsOn: day, endsOn: day, reason: line("السبب لازم يتكتب، وبيفضل في القصة الكاملة.") }),
  makeException,
);

const report = z.object({ customerId, id: z.uuid() });
const text = z.string().trim().max(5000, "النص طويل زيادة.");
const written = report.extend({ performance: text, workDone: text, recommendations: text });
export const openReport = action(z.uuid(), readReport);
export const write = change(written.extend({ finished: z.boolean() }), writeReport);
export const review = change(written.extend({ sent: z.boolean() }), reviewReport);
export const giveBack = change(report.extend({ note: line("اكتب محتاج يتعدّل إيه.") }), returnReport);
