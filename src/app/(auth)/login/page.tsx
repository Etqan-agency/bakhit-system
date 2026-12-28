import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Login } from "@/features/auth/login";
import { currentUser } from "@/server/auth/session";

const MOST_SECTIONS = 20;
export const metadata: Metadata = { title: "تسجيل الدخول" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { back, error, join, email } = await searchParams;
  if (await currentUser()) redirect("/board");
  return (
    <Login
      // The animation draws one circle per section, and this number comes from the address.
      returning={back === undefined ? undefined : Math.min(Math.max(Math.trunc(Number(back)) || 0, 0), MOST_SECTIONS)}
      invited={typeof join === "string" && typeof email === "string" ? { name: join, email } : undefined}
      notice={error ? "اللينك ده انتهى أو اتستخدم قبل كده. سجّل دخولك وهنبعتلك واحد جديد لو محتاج." : undefined}
    />
  );
}
