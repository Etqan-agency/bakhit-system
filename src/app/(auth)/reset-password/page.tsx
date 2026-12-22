import type { Metadata } from "next";
import { ResetPassword } from "@/features/auth/reset";

export const metadata: Metadata = { title: "كلمة مرور جديدة", referrer: "no-referrer" };

export default async function ResetPage({ searchParams }: PageProps<"/reset-password">) {
  const { token } = await searchParams;
  return <ResetPassword token={typeof token === "string" ? token : undefined} />;
}
