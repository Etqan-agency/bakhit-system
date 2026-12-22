import { Download, Timer } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import styles from "@/features/time/time.module.css";
import { WeekSteps } from "@/features/time/week";
import { cairoDay, formatWeekday } from "@/lib/dates";
import { employees } from "@/lib/plural";
import { askedWeek, formatSpan, weekDays } from "@/lib/time";
import { requirePage } from "@/server/auth/session";
import { type TeamWeek, teamWeek } from "@/server/domain/time";
import { Block, Page, PageHead } from "@/ui/interactive";
import { Avatar, EmptyState, Fact } from "@/ui/primitives";

export const metadata: Metadata = { title: "وقت الفريق" };

type Cell = TeamWeek["people"][number]["days"][number];
const Hours = ({ cell }: { cell: Cell }) =>
  cell.ms > 0 ? (
    cell.forgotten ? (
      <mark title="ما سجّلش انصراف">{formatSpan(cell.ms)}</mark>
    ) : (
      formatSpan(cell.ms)
    )
  ) : (
    <small>{cell.away ? "إجازة" : "—"}</small>
  );

export default async function TeamTimePage({ searchParams }: PageProps<"/team/time">) {
  const user = await requirePage("/team/time");
  const sunday = askedWeek((await searchParams).week);
  const latest = askedWeek(null);
  const { people, customers } = await teamWeek(user, sunday);
  const query = sunday === latest ? "" : `?week=${sunday}`;
  const today = cairoDay();
  const working = people.filter((p) => p.working).length;
  const forgotten = people.reduce((n, p) => n + p.forgotten, 0);
  const timed = customers.reduce((n, c) => n + c.ms, 0);
  return (
    <Page>
      <PageHead title="وقت الفريق" note="دوس على اسم الموظف عشان تشوف أيامه وتصحّح الناقص">
        <WeekSteps path="/team/time" sunday={sunday} latest={latest} />
        <a className="btn" href={`/api/time/export?week=${sunday}`}>
          <Download size={15} />
          Excel
        </a>
      </PageHead>
      <Block className="g3 facts">
        <Fact label="مجموع الأسبوع">{formatSpan(people.reduce((n, p) => n + p.total, 0))}</Fact>
        <Fact label="في الشغل دلوقتي">{working ? employees(working) : "محدش"}</Fact>
        <Fact label="محتاج مراجعة">{forgotten ? `${forgotten} من غير انصراف` : "مفيش"}</Fact>
      </Block>
      <Block className="card table-card">
        <table className={`table ${styles.team}`}>
          <thead>
            <tr>
              <th>الموظف</th>
              {weekDays(sunday).map((day) => (
                <th key={day} className="md">
                  {formatWeekday(new Date(day)).split("،")[0]}
                </th>
              ))}
              <th>المجموع</th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.id}>
                <td>
                  <Link className="row" href={`/team/time/${p.id}${query}`}>
                    <Avatar name={p.name} />
                    <span className="duo">
                      <strong>{p.name}</strong>
                      {p.working && <small>في الشغل دلوقتي</small>}
                    </span>
                  </Link>
                </td>
                {p.days.map((d) => (
                  <td key={d.day} className="md">
                    {d.day <= today && <Hours cell={d} />}
                  </td>
                ))}
                <td>
                  {p.forgotten > 0 ? <mark>{formatSpan(p.total)}</mark> : p.total > 0 ? formatSpan(p.total) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Block>
      <Block className="card pad stack">
        <h2>الوقت راح فين</h2>
        {customers.slice(0, 12).map((c) => (
          <div key={c.id} className={styles.spent}>
            <div className="between">
              <Link className="link" href={`/customers/${c.id}`}>
                {c.name}
              </Link>
              <strong>{formatSpan(c.ms)}</strong>
            </div>
            <div className="bar">
              <i style={{ width: `${(c.ms / Math.max(timed, 1)) * 100}%` }} />
            </div>
          </div>
        ))}
        {!customers.length && (
          <EmptyState icon={Timer} title="محدش شغّل العدّاد الأسبوع ده">
            الموظف بيبدأه من ملف العميل أو من قايمة المهمة.
          </EmptyState>
        )}
      </Block>
    </Page>
  );
}
