import type { Metadata } from "next";
import { IssuesDesk } from "@/features/operations/issues-desk";
import { can } from "@/lib/policy";
import { requirePage } from "@/server/auth/session";
import { listAssignees } from "@/server/domain/customers";
import { issuesDesk } from "@/server/domain/issues";
import { Page, PageHead } from "@/ui/interactive";

export const metadata: Metadata = { title: "المشكلات التقنية" };

export default async function IssuesPage({ searchParams }: PageProps<"/pipeline/issues">) {
  const user = await requirePage("/pipeline/issues");
  const { tab } = await searchParams;
  const leads = user.level === "gm" || user.level === "dept_manager";
  const [desk, people] = await Promise.all([issuesDesk(user), leads ? listAssignees(user) : []]);
  return (
    <Page>
      <PageHead title="المشكلات التقنية" note="الأخصائي بيستلم ويحل، والتشغيل ومدير الحساب مكمّلين شغلهم عادي" />
      <IssuesDesk
        {...desk}
        tab={typeof tab === "string" ? tab : undefined}
        people={people.filter((p) => p.functions.includes("technical"))}
        claims={can(user, "slot.claim", { slot: "technical" })}
      />
    </Page>
  );
}
