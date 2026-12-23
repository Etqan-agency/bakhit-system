import { visibleNav } from "@/lib/nav";
import { currentUser } from "@/server/auth/session";
import { mustSetUp } from "@/server/domain/security";

export type Landing = { path: string; sections: number };

/** Where a fresh sign-in goes, and how many rail items the card should morph into. */
export async function GET() {
  const user = await currentUser();
  const landing: Landing =
    user?.status !== "active"
      ? { path: "/pending", sections: 0 }
      : (await mustSetUp(user))
        ? { path: "/secure", sections: 0 }
        : { path: "/board", sections: visibleNav(user).length };
  return Response.json(landing);
}
