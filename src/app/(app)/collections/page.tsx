import { CalendarClock, CircleCheckBig, Clock, Download, HandCoins, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PaymentGroups } from "@/features/collections/payments";
import { cairoDay, formatDay } from "@/lib/dates";
import { daysBetween } from "@/lib/journey";
import { formatPounds } from "@/lib/money";
import { payments } from "@/lib/plural";
import { can } from "@/lib/policy";
import { requirePage } from "@/server/auth/session";
import { outstanding, received, summarise } from "@/server/domain/collections";
import { Bars, Block, Page, PageHead } from "@/ui/interactive";
import { Metric } from "@/ui/metric";
import { EmptyState } from "@/ui/primitives";

export const metadata: Metadata = { title: "التحصيل" };

const count = (n: number) => (n ? payments(n) : "مفيش");
/** 2026-12-29 as 29/12: eight of them have to fit under the chart on a phone */
const short = (day: string) => `${Number(day.slice(8))}/${Number(day.slice(5, 7))}`;

export default async function CollectionsPage() {
  const user = await requirePage("/collections");
  const [rows, latest] = await Promise.all([outstanding(user), received(user, "month")]);
  const today = cairoDay();
  const { all, late, month, weeks } = summarise(rows, today);
  const within = (from: number, to: number) =>
    rows.filter((r) => {
      const left = daysBetween(today, r.dueOn);
      return left >= from && left <= to;
    });
  const got = latest.reduce((n, p) => n + p.amount, 0);
  return (
    <Page>
      <PageHead
        title="المستحق"
        note={can(user, "collections.read_all") ? "كل الفلوس اللي لسه عند العملاء" : "العملاء اللي بتتابعهم بس"}
      >
        <a className="btn" href="/api/collections/export">
          <Download size={15} />
          تصدير Excel
        </a>
      </PageHead>
      <div className="g4 metrics">
        <Block>
          <Metric icon={Wallet} label="المتبقي" value={all.amount / 100} note={`ج.م · ${count(all.count)}`} />
        </Block>
        <Block>
          <Metric icon={Clock} label="متأخر" value={late.amount / 100} note={`ج.م · ${count(late.count)}`} />
        </Block>
        <Block>
          <Metric
            icon={CalendarClock}
            label="خلال 30 يوم"
            value={month.amount / 100}
            note={`ج.م · ${count(month.count)}`}
          />
        </Block>
        <Block>
          <Metric
            icon={CircleCheckBig}
            label="تحصّل الشهر ده"
            value={got / 100}
            note={`ج.م · ${count(latest.length)}`}
          />
        </Block>
      </div>
      <div className="split">
        <Block className="card pad stack">
          <div className="between">
            <h2>المستحق في الـ 8 أسابيع الجاية</h2>
            <small>بالجنيه، من غير المتأخر</small>
          </div>
          <Bars
            label="المستحق في كل أسبوع"
            points={weeks.map((w) => ({ label: short(w.from), value: w.amount / 100 }))}
          />
        </Block>
        <Block className="card pad stack">
          <div className="between">
            <h2>آخر التحصيلات</h2>
            <Link className="link" href="/collections/received">
              كلها
            </Link>
          </div>
          {latest.slice(0, 5).map((p) => (
            <div key={p.id} className="searchline">
              <span className="duo">
                <strong>{p.customer.name}</strong>
                <small>{p.receivedAt && formatDay(p.receivedAt)}</small>
              </span>
              <span className="num">{formatPounds(p.amount)}</span>
            </div>
          ))}
          {!latest.length && <small>لسه مفيش حاجة وصلت الشهر ده.</small>}
        </Block>
      </div>
      <Block className="card pad stack">
        {rows.length ? (
          <PaymentGroups
            groups={[
              { title: "متأخر", payments: rows.filter((r) => r.dueOn < today) },
              { title: "خلال 7 أيام", payments: within(0, 7) },
              { title: "خلال الشهر", payments: within(8, 30) },
              { title: "لاحقًا", payments: within(31, Number.POSITIVE_INFINITY) },
            ]}
          />
        ) : (
          <EmptyState icon={HandCoins} title="مفيش فلوس مستحقة">
            كل الدفعات المتسجّلة وصلت.
          </EmptyState>
        )}
      </Block>
    </Page>
  );
}
