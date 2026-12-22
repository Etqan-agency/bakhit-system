import type { Metadata } from "next";
import { OperationsDesk } from "@/features/operations/operations-desk";
import { can } from "@/lib/policy";
import { requirePage } from "@/server/auth/session";
import { listAssignees } from "@/server/domain/customers";
import { listTemplates, myTasks, operationsDesk } from "@/server/domain/operations";
import { reportsDesk } from "@/server/domain/reports";
import { Page, PageHead } from "@/ui/interactive";

export const metadata: Metadata = { title: "التشغيل" };

export default async function OperationsPage({ searchParams }: PageProps<"/pipeline/operations">) {
  const user = await requirePage("/pipeline/operations");
  const { tab } = await searchParams;
  const leads = user.level === "gm" || user.level === "dept_manager";
  const [desk, tasks, templates, people, reports] = await Promise.all([
    operationsDesk(user),
    myTasks(user),
    listTemplates(),
    leads ? listAssignees(user) : [],
    reportsDesk(user),
  ]);
  return (
    <Page>
      <PageHead title="التشغيل" note="عملاءك ومهامك عليهم. أي كلام مع العميل بيمشي عن طريق مدير الحساب" />
      <OperationsDesk
        {...desk}
        tab={typeof tab === "string" ? tab : undefined}
        tasks={tasks}
        reports={reports.filter((r) => r.writes && r.status === "not_started")}
        templates={templates}
        people={people.filter((p) => p.functions.includes("operations"))}
        claims={can(user, "slot.claim", { slot: "operations" })}
      />
    </Page>
  );
}
