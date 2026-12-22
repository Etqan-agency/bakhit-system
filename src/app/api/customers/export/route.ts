import ExcelJS from "exceljs";
import { z } from "zod";
import { parseCustomerQuery } from "@/lib/customer-query";
import { cairoDay } from "@/lib/dates";
import { SOURCE, STAGE } from "@/lib/labels";
import { currentUser } from "@/server/auth/session";
import { listCustomers } from "@/server/domain/customers";

/** The same list the person sees, with the same filters and permissions, as a spreadsheet. */
export async function GET(request: Request) {
  const user = await currentUser();
  if (user?.status !== "active") return new Response(null, { status: 401 });
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const ids = params.ids === undefined ? undefined : z.array(z.uuid()).max(500).safeParse(params.ids.split(","));
  if (ids && !ids.success) return new Response(null, { status: 400 });
  const rows = await listCustomers(user, parseCustomerQuery(params), { ids: ids?.data, limit: null });

  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("العملاء", { views: [{ rightToLeft: true, state: "frozen", ySplit: 1 }] });
  sheet.columns = [
    { header: "العميل", key: "name", width: 32 },
    { header: "الخدمة", key: "services", width: 34 },
    { header: "المرحلة", key: "stage", width: 18 },
    { header: "المسؤول", key: "owner", width: 22 },
    { header: "المصدر", key: "source", width: 16 },
    { header: "قيمة الصفقة (ج.م)", key: "value", width: 20, style: { numFmt: "#,##0.00" } },
    { header: "تاريخ الصفقة", key: "date", width: 16, style: { numFmt: "yyyy-mm-dd" } },
    { header: "نهاية الاشتراك", key: "ends", width: 16, style: { numFmt: "yyyy-mm-dd" } },
  ];
  sheet.getRow(1).font = { bold: true };
  sheet.autoFilter = "A1:H1";
  for (const r of rows) {
    sheet.addRow({
      name: r.name,
      services: r.services.join("، "),
      stage: STAGE[r.stage],
      owner: r.owner?.name ?? "",
      source: SOURCE[r.source],
      value: r.deal?.value == null ? null : r.deal.value / 100,
      date: r.deal?.date ? new Date(cairoDay(r.deal.date)) : null,
      ends: r.endsOn ? new Date(r.endsOn) : null,
    });
  }
  return new Response(new Uint8Array(await book.xlsx.writeBuffer()), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="customers-${cairoDay()}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
