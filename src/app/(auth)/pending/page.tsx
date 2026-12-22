import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Pending } from "@/features/auth/pending";
import { currentUser } from "@/server/auth/session";
import { isCompanyEmail } from "@/server/domain/people";

export const metadata: Metadata = { title: "بانتظار الموافقة" };

export default async function PendingPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.status === "active") redirect("/board");
  return <Pending name={user.name} approver={isCompanyEmail(user.email) ? "مدير القسم" : "المدير العام"} />;
}
