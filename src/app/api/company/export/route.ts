import { can } from "@/lib/policy";
import { currentUser } from "@/server/auth/session";
import { companyMonths } from "@/server/domain/company";
import { POUNDS, sheetResponse } from "@/server/sheet";

/** The last twelve months, a line each */
export async function GET() {
  const user = await currentUser();
  if (user?.status !== "active") return new Response(null, { status: 401 });
  if (!can(user, "company.read")) return new Response(null, { status: 404 });
  const months = await companyMonths(user);
  return sheetResponse({
    file: "company",
    title: "أرقام الشركة",
    columns: [
      { header: "الشهر", key: "month", width: 14, style: { numFmt: "yyyy-mm" } },
      { header: "الإيراد المتكرر", key: "recurring", width: 18, style: POUNDS },
      { header: "مشتركين", key: "subscribers", width: 12 },
      { header: "فلوس دخلت", key: "received", width: 18, style: POUNDS },
      { header: "صفقات جديدة", key: "won", width: 14 },
      { header: "قيمتها", key: "wonValue", width: 18, style: POUNDS },
      { header: "اشتراكات خلصت", key: "ended", width: 16 },
      { header: "اتجدّدت", key: "renewed", width: 12 },
    ],
    rows: months.map((m) => ({
      ...m,
      month: new Date(m.month),
      recurring: m.recurring / 100,
      received: m.received / 100,
      wonValue: m.wonValue / 100,
    })),
  });
}
