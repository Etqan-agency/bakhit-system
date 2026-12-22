import { addMonths } from "./dates";

export type Payment = { amount: number; dueOn: string };
export const MOST_PAYMENTS = 24;

/** Equal parts in whole pounds, a month apart, starting on the day of payment. The last part takes the rest. */
export function splitPayments(value: number, parts: number, paidOn: string): Payment[] {
  const share = Math.floor(value / parts / 100) * 100;
  return Array.from({ length: parts }, (_, i) => ({
    amount: i === parts - 1 ? value - share * (parts - 1) : share,
    dueOn: addMonths(paidOn, i),
  }));
}

/** What is wrong with a payment plan, or null. The dialog and the server both ask. */
export function paymentsProblem(value: number, paidOn: string, payments: Payment[]): string | null {
  if (!payments.length || payments.length > MOST_PAYMENTS) return `عدد الدفعات من 1 لـ ${MOST_PAYMENTS}.`;
  if (payments.some((p) => p.amount <= 0)) return "كل دفعة لازم يكون ليها مبلغ.";
  if (payments[0]?.dueOn !== paidOn) return "أول دفعة بتاريخ الدفع نفسه.";
  if (payments.some((p, i) => i > 0 && p.dueOn <= (payments[i - 1]?.dueOn ?? ""))) {
    return "تواريخ الدفعات لازم تكون بالترتيب.";
  }
  if (payments.reduce((sum, p) => sum + p.amount, 0) !== value) return "مجموع الدفعات مش مساوي لقيمة الصفقة.";
  return null;
}
