import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Showcase } from "@/features/design/showcase";
import { can } from "@/lib/policy";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "نظام التصميم" };

export default async function DesignPage() {
  if (!can(await requireUser(), "settings.manage")) notFound();
  return <Showcase />;
}
