import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Secure } from "@/features/auth/secure";
import { currentUser } from "@/server/auth/session";
import { mustSetUp } from "@/server/domain/security";

export const metadata: Metadata = { title: "الدخول بخطوتين" };

/** BR-28: the only page for whoever has to have it and has not set it up yet */
export default async function SecurePage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.status !== "active" || !(await mustSetUp(user))) redirect("/board");
  return <Secure name={user.name} />;
}
