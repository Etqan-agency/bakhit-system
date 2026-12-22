import { formatDay } from "@/lib/dates";
import { can } from "@/lib/policy";
import { askedWeek, cairoTime } from "@/lib/time";
import { currentUser } from "@/server/auth/session";
import { teamWeek } from "@/server/domain/time";
import { DAY, sheetResponse } from "@/server/sheet";

/** A line for each person and day of one week, with the hours as a number that adds up */
export async function GET(request: Request) {
  const user = await currentUser();
  if (user?.status !== "active") return new Response(null, { status: 401 });
  if (!can(user, "time.team")) return new Response(null, { status: 404 });
  const sunday = askedWeek(new URL(request.url).searchParams.get("week"));
  const { people } = await teamWeek(user, sunday);
  return sheetResponse({
    file: `time-${sunday}`,
    title: `أسبوع ${formatDay(new Date(sunday))}`,
    columns: [
      { header: "الموظف", key: "name", width: 26 },
      { header: "اليوم", key: "day", width: 14, style: DAY },
      { header: "أول دخول", key: "first", width: 12 },
      { header: "آخر انصراف", key: "last", width: 12 },
      { header: "الساعات", key: "hours", width: 12, style: { numFmt: "0.00" } },
      { header: "ملاحظة", key: "note", width: 22 },
    ],
    rows: people.flatMap((p) =>
      p.days
        .filter((d) => d.ms > 0 || d.away)
        .map((d) => ({
          name: p.name,
          day: new Date(d.day),
          first: d.first ? cairoTime(d.first) : "",
          last: d.last ? cairoTime(d.last) : "",
          hours: d.ms / 3_600_000,
          note: d.away ? "إجازة" : d.forgotten ? "ما سجّلش انصراف" : "",
        })),
    ),
  });
}
