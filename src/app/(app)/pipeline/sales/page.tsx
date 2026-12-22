import type { Metadata } from "next";
import { z } from "zod";
import { NewCustomer } from "@/features/customers/new-customer";
import { SalesBoard } from "@/features/pipeline/sales-board";
import { can } from "@/lib/policy";
import { requirePage } from "@/server/auth/session";
import { listAssignees, listServices } from "@/server/domain/customers";
import { dealChoices, salesBoard, salesOwners } from "@/server/domain/sales";
import { followUpAfter } from "@/server/domain/settings";
import { Page, PageHead } from "@/ui/interactive";

export const metadata: Metadata = { title: "المبيعات" };

export default async function SalesPage({ searchParams }: PageProps<"/pipeline/sales">) {
  const user = await requirePage("/pipeline/sales");
  const search = await searchParams;
  const owner = z.uuid().optional().catch(undefined).parse(search.owner);
  const all = search.closed === "all";
  const leads = user.level === "gm" || user.level === "dept_manager";
  const [cards, choices, people, owners, services, quietDays] = await Promise.all([
    salesBoard(user, { owner, all }),
    dealChoices(),
    leads ? listAssignees(user) : [],
    salesOwners(user),
    listServices(),
    followUpAfter(),
  ]);
  return (
    <Page>
      <PageHead title="المبيعات" note="من أول طلب لحد ما الصفقة تتقفل. اسحب الكارت أو افتح قايمته">
        {can(user, "customer.create") && <NewCustomer services={services} people={people} />}
      </PageHead>
      <SalesBoard
        cards={cards}
        choices={choices}
        people={people}
        owners={owners}
        owner={owner}
        all={all}
        followUpAfter={quietDays}
        editable={user.level !== "dept_viewer"}
      />
    </Page>
  );
}
