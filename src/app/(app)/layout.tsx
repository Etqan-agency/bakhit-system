import type { ReactNode } from "react";
import { requireUser } from "@/server/auth/session";
import { Shell } from "@/ui/shell/shell";

export default async function AppLayout({ children }: { children: ReactNode }) {
  return <Shell user={await requireUser()}>{children}</Shell>;
}
