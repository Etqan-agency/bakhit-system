import { visibleNav } from "@/lib/nav";
import { currentUser } from "@/server/auth/session";

export type Landing = { path: string; sections: number };

/** Where a fresh sign-in goes, and how many rail items the card should morph into. */
export async function GET() {
  const user = await currentUser();
  const landing: Landing =
    user?.status === "active"
      ? { path: "/board", sections: visibleNav(user).length }
      : { path: "/pending", sections: 0 };
  return Response.json(landing);
}
