import type { Metadata } from "next";
import { Applicants } from "@/features/people/applicants";
import { Members } from "@/features/people/members";
import { employees } from "@/lib/plural";
import { requirePage } from "@/server/auth/session";
import { listApplicants, listDepartments, listMembers } from "@/server/domain/people";
import { Block, Page, PageHead } from "@/ui/interactive";

export const metadata: Metadata = { title: "الموظفين" };

export default async function MembersPage() {
  const user = await requirePage("/team/members");
  const [members, applicants, departments] = await Promise.all([
    listMembers(user),
    listApplicants(user),
    listDepartments(),
  ]);
  return (
    <Page>
      <PageHead title="الموظفين" note="مين يدخل السيستم، وفي أنهي قسم، وبأي صلاحية" />
      <Applicants actor={user} applicants={applicants} departments={departments} />
      <Block className="card table-card">
        <Members members={members} departments={departments} />
        <div className="table-foot">
          <span>{employees(members.length)}</span>
        </div>
      </Block>
    </Page>
  );
}
