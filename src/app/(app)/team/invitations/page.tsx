import type { Metadata } from "next";
import { Invitations, InviteButton } from "@/features/people/invitations";
import { can } from "@/lib/policy";
import { requirePage } from "@/server/auth/session";
import { listDepartments, listInvitations } from "@/server/domain/people";
import { Block, Page, PageHead } from "@/ui/interactive";

export const metadata: Metadata = { title: "الدعوات" };

export default async function InvitationsPage() {
  const user = await requirePage("/team/invitations");
  const [rows, departments] = await Promise.all([listInvitations(user), listDepartments()]);
  const own = departments.filter((d) => can(user, "user.invite", { departmentId: d.id }));
  return (
    <Page>
      <PageHead title="الدعوات" note="اللي معاه دعوة بيدخل قسمه على طول، من غير ما يستنى موافقة">
        {own.length > 0 && <InviteButton departments={own} />}
      </PageHead>
      <Block className="card table-card">
        <Invitations rows={rows} manages={own.length > 0} />
      </Block>
    </Page>
  );
}
