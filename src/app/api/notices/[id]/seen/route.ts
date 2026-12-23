import { z } from "zod";
import { activeUser } from "@/server/auth/session";
import { readNotice } from "@/server/domain/notices";

/** For `public/sw.js`, which cannot call a server action: a tap on a notification is seeing it. */
export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await activeUser();
  if (!user) return new Response(null, { status: 401 });
  const id = z.uuid().safeParse((await params).id);
  if (id.success) await readNotice(user, id.data);
  return new Response(null, { status: 204 });
}
