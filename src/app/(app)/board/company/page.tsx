import { CalendarSync, Download, Handshake, Repeat, Wallet } from "lucide-react";
import type { Metadata } from "next";
import styles from "@/features/company/company.module.css";
import { MonthsChart, SpanKeys } from "@/features/company/controls";
import { Change, Funnel, Gone, NoRows, Reasons, Sellers, Sources, Waits } from "@/features/company/parts";
import { formatDay } from "@/lib/dates";
import { formatPounds } from "@/lib/money";
import { customers, deals, payments } from "@/lib/plural";
import { askedSpan, spanOf } from "@/lib/span";
import { requirePage } from "@/server/auth/session";
import { companyFigures, companyMonths } from "@/server/domain/company";
import { Block, Page, PageHead } from "@/ui/interactive";
import { Metric } from "@/ui/metric";

export const metadata: Metadata = { title: "أرقام الشركة" };

const monthName = (day: string) => new Date(day).toLocaleDateString("ar-EG", { timeZone: "UTC", month: "long" });
const pounds = (piasters: number) => Math.round(piasters / 100);
/** Says nothing when there was nothing: a company in its first year has no year before. */
const was = (piasters: number) => (piasters ? ` · كان ${formatPounds(Math.round(piasters / 100) * 100)}` : "");

export default async function CompanyPage({ searchParams }: PageProps<"/board/company">) {
  const user = await requirePage("/board/company");
  const key = askedSpan((await searchParams).span);
  const span = spanOf(key);
  const [figures, months] = await Promise.all([companyFigures(user, span), companyMonths(user)]);
  const { recurring, money, sales, renewals } = figures;
  const { before } = span;
  const day = (d: string) => formatDay(new Date(d), key === "year");
  return (
    <Page>
      <PageHead
        title="أرقام الشركة"
        note={`${day(span.from)} لـ ${day(span.to)}، والمقارنة مع ${day(before.from)} لـ ${day(before.to)}`}
      >
        <SpanKeys value={key} />
        <a className="btn" href="/api/company/export">
          <Download size={15} />
          Excel
        </a>
      </PageHead>
      <div className="g4 metrics">
        <Block>
          <Metric
            icon={Repeat}
            label="إيراد متكرر"
            value={pounds(recurring.now.amount)}
            note={`ج.م في الشهر من ${customers(recurring.now.customers)}${was(recurring.before.amount)}`}
            aside={<Change now={recurring.now.amount} before={recurring.before.amount} />}
          />
        </Block>
        <Block>
          <Metric
            icon={Wallet}
            label="فلوس دخلت"
            value={pounds(money.now.amount)}
            note={`ج.م · ${money.now.count ? payments(money.now.count) : "مفيش دفعات"}${was(money.before.amount)}`}
            aside={<Change now={money.now.amount} before={money.before.amount} />}
          />
        </Block>
        <Block>
          <Metric
            icon={Handshake}
            label="صفقات جديدة"
            value={pounds(sales.now.value)}
            note={`ج.م · ${sales.now.won ? deals(sales.now.won) : "مفيش صفقات"}${was(sales.before.value)}`}
            aside={<Change now={sales.now.value} before={sales.before.value} />}
          />
        </Block>
        <Block>
          <Metric
            icon={CalendarSync}
            label="نسبة التجديد"
            value={renewals.now.rate}
            suffix="%"
            note={
              renewals.now.ended
                ? `جدّد ${renewals.now.renewed} من ${renewals.now.ended} خلص اشتراكهم${renewals.before.rate === null ? "" : ` · كانت ${renewals.before.rate}%`}`
                : "مفيش اشتراك خلص في الفترة دي"
            }
          />
        </Block>
      </div>
      <div className="split">
        <Block className="card pad stack">
          <MonthsChart
            months={months.map((m) => ({
              label: monthName(m.month),
              recurring: pounds(m.recurring),
              received: pounds(m.received),
              won: pounds(m.wonValue),
            }))}
          />
        </Block>
        <Block className="card pad stack">
          <h2>خلص اشتراكهم وما جدّدوش</h2>
          <Gone gone={figures.gone} />
        </Block>
      </div>
      <div className="split">
        <Block className="card pad stack">
          <div className="between">
            <h2>رحلة العميل الجديد</h2>
            <small>اللي دخلوا في الفترة دي، ووصلوا لفين لحد دلوقتي</small>
          </div>
          <Funnel funnel={figures.funnel} />
        </Block>
        <Block className="card pad stack">
          <h2>بناخد وقت قد إيه</h2>
          <Waits waits={figures.waits} />
          <small>الرقم اللي في النص: نص الحالات أسرع منه ونصها أبطأ.</small>
        </Block>
      </div>
      <div className={styles.pair}>
        <Block className="card pad stack">
          <h2>العملاء جايين منين</h2>
          {figures.sources.length ? <Sources sources={figures.sources} /> : <NoRows />}
        </Block>
        <Block className="card pad stack">
          <h2>الصفقات اللي اتقفلت، بالموظف</h2>
          {figures.sellers.length ? <Sellers sellers={figures.sellers} /> : <NoRows />}
        </Block>
      </div>
      <Block className="card pad stack">
        <h2>بنخسر الصفقات ليه</h2>
        <Reasons reasons={figures.reasons} />
      </Block>
    </Page>
  );
}
