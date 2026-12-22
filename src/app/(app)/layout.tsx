import type { ReactNode } from "react";
import { requireUser } from "@/server/auth/session";
import { deskOf } from "@/server/desk";
import { Shell } from "@/ui/shell/shell";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  return (
    <Shell user={user} desk={await deskOf(user)}>
      {children}
    </Shell>
  );
}
