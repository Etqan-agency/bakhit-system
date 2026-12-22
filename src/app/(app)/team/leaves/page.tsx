import type { Metadata } from "next";
import { LeaveButton, Leaves } from "@/features/people/leaves";
import { cairoDay } from "@/lib/dates";
import { can } from "@/lib/policy";
import { requirePage } from "@/server/auth/session";
import { listLeaves } from "@/server/domain/leaves";
import { listMembers } from "@/server/domain/people";
import { Block, Page, PageHead } from "@/ui/interactive";

export const metadata: Metadata = { title: "الإجازات" };

export default async function LeavesPage() {
  const user = await requirePage("/team/leaves");
  const [rows, members] = await Promise.all([listLeaves(user), listMembers(user)]);
  const active = members.filter((m) => m.status === "active");
  const pick = ({ id, name, departmentId }: (typeof active)[number]) => ({ id, name, departmentId });
  const people = active.filter((m) => can(user, "leave.manage", m)).map(pick);
  return (
    <Page>
      <PageHead title="الإجازات" note="اللي في إجازة بيعدّي عليه التوزيع، وشغله بيظهر عند البديل">
        {people.length > 0 && <LeaveButton people={people} colleagues={active.map(pick)} today={cairoDay()} />}
      </PageHead>
      <Block className="card table-card">
        <Leaves rows={rows} />
      </Block>
    </Page>
  );
}
