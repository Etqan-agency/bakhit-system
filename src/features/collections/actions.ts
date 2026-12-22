"use server";
import { z } from "zod";
import { PAY_METHODS } from "@/lib/labels";
import { change } from "@/server/change";
import { confirmPayment, remindPayment, revertPayment } from "@/server/domain/collections";

const payment = z.object({ customerId: z.uuid(), id: z.uuid() });

export const confirm = change(
  payment.extend({ receivedOn: z.iso.date("راجع تاريخ الاستلام."), method: z.enum(PAY_METHODS, "اختار طريقة الدفع.") }),
  confirmPayment,
);
export const revert = change(payment, revertPayment);
export const remind = change(payment, remindPayment);
