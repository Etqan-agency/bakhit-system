import type { Metadata } from "next";
import { AccountsDesk } from "@/features/accounts/accounts-desk";
import { can } from "@/lib/policy";
import { requirePage } from "@/server/auth/session";
import { listAssignees } from "@/server/domain/customers";
import { reportsDesk } from "@/server/domain/reports";
import { dealChoices } from "@/server/domain/sales";
import { accountsDesk } from "@/server/domain/subscriptions";
import { Page, PageHead } from "@/ui/interactive";

export const metadata: Metadata = { title: "إدارة الحسابات" };

export default async function AccountsPage({ searchParams }: PageProps<"/pipeline/accounts">) {
  const user = await requirePage("/pipeline/accounts");
  const { tab } = await searchParams;
  const manages = user.level === "gm" || user.level === "dept_manager";
  const [desk, reports, choices, people] = await Promise.all([
    accountsDesk(user),
    reportsDesk(user),
    dealChoices(),
    manages ? listAssignees(user) : [],
  ]);
  return (
    <Page>
      <PageHead title="إدارة الحسابات" note="التجديد والتقارير وكل كلام مع العميل بعد ما استلمناه" />
      <AccountsDesk
        {...desk}
        tab={typeof tab === "string" ? tab : undefined}
        reports={reports.filter((r) => r.reviews || user.level === "dept_viewer")}
        choices={choices}
        people={people.filter((p) => p.functions.includes("account_mgmt"))}
        claims={can(user, "slot.claim", { slot: "account_manager" })}
        leads={user.level !== "employee"}
        works={user.level !== "dept_viewer"}
        except={can(user, "subscription.make_exception")}
      />
    </Page>
  );
}
