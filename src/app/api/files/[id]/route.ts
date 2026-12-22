import { z } from "zod";
import { currentUser } from "@/server/auth/session";
import { findFile, opensInBrowser } from "@/server/domain/files";
import { read } from "@/server/storage";

export async function GET(_: Request, { params }: RouteContext<"/api/files/[id]">) {
  const user = await currentUser();
  if (user?.status !== "active") return new Response(null, { status: 401 });
  const id = z.uuid().safeParse((await params).id);
  const file = id.success ? await findFile(user, id.data) : null;
  if (!file) return new Response(null, { status: 404 });
  const how = opensInBrowser(file.mime) ? "inline" : "attachment";
  return new Response(read(file.storageKey), {
    headers: {
      "Content-Type": file.mime,
      "Content-Length": String(file.size),
      "Content-Disposition": `${how}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
