import { z } from "zod";
import { parseCustomerQuery } from "@/lib/customer-query";
import { cairoDay } from "@/lib/dates";
import { SOURCE, STAGE } from "@/lib/labels";
import { currentUser } from "@/server/auth/session";
import { listCustomers } from "@/server/domain/customers";
import { DAY, POUNDS, sheetResponse } from "@/server/sheet";

/** The same list the person sees, with the same filters and permissions, as a spreadsheet. */
export async function GET(request: Request) {
  const user = await currentUser();
  if (user?.status !== "active") return new Response(null, { status: 401 });
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const ids = params.ids === undefined ? undefined : z.array(z.uuid()).max(500).safeParse(params.ids.split(","));
  if (ids && !ids.success) return new Response(null, { status: 400 });
  const rows = await listCustomers(user, parseCustomerQuery(params), { ids: ids?.data, limit: null });
  return sheetResponse({
    file: "customers",
    title: "العملاء",
    columns: [
      { header: "العميل", key: "name", width: 32 },
      { header: "الخدمة", key: "services", width: 34 },
      { header: "المرحلة", key: "stage", width: 18 },
      { header: "المسؤول", key: "owner", width: 22 },
      { header: "المصدر", key: "source", width: 16 },
      { header: "قيمة الصفقة (ج.م)", key: "value", width: 20, style: POUNDS },
      { header: "تاريخ الصفقة", key: "date", width: 16, style: DAY },
      { header: "نهاية الاشتراك", key: "ends", width: 16, style: DAY },
    ],
    rows: rows.map((r) => ({
      name: r.name,
      services: r.services.join("، "),
      stage: STAGE[r.stage],
      owner: r.owner?.name ?? "",
      source: SOURCE[r.source],
      value: r.deal?.value == null ? null : r.deal.value / 100,
      date: r.deal?.date ? new Date(cairoDay(r.deal.date)) : null,
      ends: r.endsOn ? new Date(r.endsOn) : null,
    })),
  });
}
