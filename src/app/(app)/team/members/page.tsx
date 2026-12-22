import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Applicants } from "@/features/people/applicants";
import { FUNCTION, LEVEL } from "@/lib/labels";
import { can } from "@/lib/policy";
import { requireUser } from "@/server/auth/session";
import { listApplicants, listDepartments, listMembers } from "@/server/domain/people";
import { Block, Page, PageHead } from "@/ui/interactive";
import { Avatar, Chip } from "@/ui/primitives";

export const metadata: Metadata = { title: "الموظفين" };

export default async function MembersPage() {
  const user = await requireUser();
  if (!can(user, "team.read")) notFound();
  const [members, applicants, departments] = await Promise.all([
    listMembers(user),
    listApplicants(user),
    listDepartments(),
  ]);
  const departmentName = new Map(departments.map((d) => [d.id, d.name]));
  return (
    <Page>
      <PageHead title="الموظفين" note="مين يدخل السيستم، وفي أنهي قسم، وبأي صلاحية" />
      <Applicants actor={user} applicants={applicants} departments={departments} />
      <Block className="card table-card">
        <table className="table">
          <thead>
            <tr>
              <th>الموظف</th>
              <th className="md">القسم</th>
              <th className="md">الوظائف</th>
              <th>الصلاحية</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id}>
                <td>
                  <span className="row">
                    <Avatar name={m.name} />
                    <span className="duo">
                      <strong>{m.name}</strong>
                      <small>
                        <bdi>{m.email}</bdi>
                      </small>
                    </span>
                  </span>
                </td>
                <td className="md">{m.departmentId ? departmentName.get(m.departmentId) : "كل الأقسام"}</td>
                <td className="md">{m.functions.map((f) => FUNCTION[f]).join("، ") || "—"}</td>
                <td>
                  <Chip tone={m.level === "employee" ? undefined : "info"}>{LEVEL[m.level]}</Chip>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="table-foot">
          <span>
            <span className="num">{members.length}</span> موظف
          </span>
        </div>
      </Block>
    </Page>
  );
}
