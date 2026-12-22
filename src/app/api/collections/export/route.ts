import { z } from "zod";
import { cairoDay } from "@/lib/dates";
import { currentUser } from "@/server/auth/session";
import { outstanding, PERIODS, type Period, received } from "@/server/domain/collections";
import { DAY, POUNDS, sheetResponse } from "@/server/sheet";

/** What is owed, or with `period` what came in: the same rows the person sees on the page. */
export async function GET(request: Request) {
  const user = await currentUser();
  if (user?.status !== "active") return new Response(null, { status: 401 });
  const asked = new URL(request.url).searchParams.get("period");
  const period = z.enum(Object.keys(PERIODS) as Period[]).safeParse(asked);
  if (asked !== null && !period.success) return new Response(null, { status: 400 });
  const rows = period.success ? await received(user, period.data) : await outstanding(user);
  return sheetResponse({
    file: period.success ? "received" : "outstanding",
    title: period.success ? "التحصيلات" : "المستحق",
    columns: [
      { header: "العميل", key: "name", width: 32 },
      { header: "المسؤول", key: "follower", width: 22 },
      { header: "القسط", key: "part", width: 12 },
      { header: "المبلغ (ج.م)", key: "amount", width: 16, style: POUNDS },
      { header: "الموعد", key: "due", width: 14, style: DAY },
      ...(period.success
        ? [
            { header: "وصلت", key: "received", width: 14, style: DAY },
            { header: "الطريقة", key: "method", width: 16 },
            { header: "أكّدها", key: "by", width: 22 },
          ]
        : [{ header: "آخر تذكير", key: "reminded", width: 14, style: DAY }]),
    ],
    rows: rows.map((p) => ({
      name: p.customer.name,
      follower: p.follower ?? "",
      part: `${p.seq} من ${p.parts}`,
      amount: p.amount / 100,
      due: new Date(p.dueOn),
      received: p.receivedAt && new Date(cairoDay(p.receivedAt)),
      method: p.method ?? "",
      by: p.confirmedBy ?? "",
      reminded: p.remindedAt && new Date(cairoDay(p.remindedAt)),
    })),
  });
}
