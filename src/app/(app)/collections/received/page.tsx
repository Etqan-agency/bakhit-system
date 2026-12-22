import { Download, WalletCards } from "lucide-react";
import type { Metadata } from "next";
import { z } from "zod";
import { PaymentGroups } from "@/features/collections/payments";
import { PeriodKeys } from "@/features/collections/period";
import { formatPounds } from "@/lib/money";
import { payments } from "@/lib/plural";
import { requirePage } from "@/server/auth/session";
import { PERIODS, type Period, received } from "@/server/domain/collections";
import { Block, Page, PageHead } from "@/ui/interactive";
import { EmptyState } from "@/ui/primitives";

export const metadata: Metadata = { title: "آخر التحصيلات" };

const names = Object.entries(PERIODS) as [Period, string][];

export default async function ReceivedPage({ searchParams }: PageProps<"/collections/received">) {
  const user = await requirePage("/collections/received");
  const period = z
    .enum(names.map(([key]) => key))
    .catch("month")
    .parse((await searchParams).period);
  const rows = await received(user, period);
  return (
    <Page>
      <PageHead title="آخر التحصيلات" note="السيستم بيسجّل اللي وصل بس، ومش بيستقبل فلوس">
        <PeriodKeys value={period} options={names} />
        <a className="btn" href={`/api/collections/export?period=${period}`}>
          <Download size={15} />
          تصدير Excel
        </a>
      </PageHead>
      <Block className="card pad stack">
        {rows.length ? (
          <>
            <div className="between">
              <h2>{payments(rows.length)}</h2>
              <strong>
                <span className="num">{formatPounds(rows.reduce((n, p) => n + p.amount, 0))}</span> ج.م
              </strong>
            </div>
            <PaymentGroups groups={[{ title: "", payments: rows }]} />
          </>
        ) : (
          <EmptyState icon={WalletCards} title="مفيش حاجة وصلت في الفترة دي">
            أول ما دفعة تتأكد هتظهر هنا.
          </EmptyState>
        )}
      </Block>
    </Page>
  );
}
