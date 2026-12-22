import { z } from "zod";
import { currentUser } from "@/server/auth/session";
import { addFile, MAX_FILE_BYTES } from "@/server/domain/files";
import { DomainError } from "@/server/errors";

const refuse = (error: string, status: number) => Response.json({ error }, { status });

export async function POST(request: Request, { params }: RouteContext<"/api/customers/[id]/files">) {
  const user = await currentUser();
  if (user?.status !== "active") return refuse("سجّل دخولك الأول.", 401);
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return refuse("العميل ده مش موجود.", 404);
  // Refused before reading it into memory. The form around the file adds a little.
  const length = Number(request.headers.get("content-length"));
  if (!length || length > MAX_FILE_BYTES + 10_000) return refuse("أقصى حجم للملف 20 ميجا.", 413);
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return refuse("مفيش ملف.", 400);
  try {
    await addFile(user, id.data, {
      name: file.name.slice(-200),
      content: new Uint8Array(await file.arrayBuffer()),
      receipt: form?.get("receipt") === "1",
    });
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof DomainError) return refuse(error.message, 422);
    throw error;
  }
}
