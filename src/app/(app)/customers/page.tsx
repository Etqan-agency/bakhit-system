import { CircleCheckBig, CircleX, Handshake, Percent } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CustomerList } from "@/features/customers/list";
import { NewCustomer } from "@/features/customers/new-customer";
import { customerSearch, PAGE_SIZE, parseCustomerQuery } from "@/lib/customer-query";
import { deals } from "@/lib/plural";
import { can } from "@/lib/policy";
import { requireUser } from "@/server/auth/session";
import { listAssignees, listCustomers, listServices, summariseCustomers } from "@/server/domain/customers";
import { listViews } from "@/server/domain/views";
import { Block, Page, PageHead } from "@/ui/interactive";
import { Metric } from "@/ui/metric";

export const metadata: Metadata = { title: "العملاء" };

export default async function CustomersPage({ searchParams }: PageProps<"/customers">) {
  const user = await requireUser();
  const query = parseCustomerQuery(await searchParams);
  const [rows, totals, services, people, views] = await Promise.all([
    listCustomers(user, query),
    summariseCustomers(user, query),
    listServices(),
    listAssignees(user),
    listViews(user),
  ]);
  const last = Math.max(1, Math.ceil(totals.matching / PAGE_SIZE));
  if (query.page > last) redirect(`/customers${customerSearch(query, { page: last })}`);
  const canAssign = user.level === "gm" || user.level === "dept_manager";
  return (
    <Page>
      <PageHead title="العملاء" note="كل عميل فين دلوقتي، ومع مين">
        {can(user, "customer.create") && <NewCustomer services={services} people={canAssign ? people : []} />}
      </PageHead>
      <div className="g4 metrics">
        <Block>
          <Metric
            icon={Handshake}
            label="قيد التفاوض"
            value={totals.open.value / 100}
            note={`ج.م · ${deals(totals.open.count)}`}
          />
        </Block>
        <Block>
          <Metric
            icon={CircleCheckBig}
            label="صفقات رابحة"
            value={totals.won.value / 100}
            note={`ج.م · ${deals(totals.won.count)}`}
          />
        </Block>
        <Block>
          <Metric
            icon={CircleX}
            label="صفقات خاسرة"
            value={totals.lost.value / 100}
            note={`ج.م · ${deals(totals.lost.count)}`}
          />
        </Block>
        <Block>
          <Metric
            icon={Percent}
            label="نسبة الفوز"
            value={totals.winRate ?? 0}
            suffix="%"
            note={totals.winRate === null ? "لسه مفيش صفقات اتقفلت" : "من الصفقات اللي اتقفلت"}
          />
        </Block>
      </div>
      <CustomerList
        query={query}
        rows={rows}
        matching={totals.matching}
        all={totals.all}
        stages={totals.stages}
        services={services}
        people={people}
        canAssign={canAssign}
        views={views}
      />
    </Page>
  );
}
