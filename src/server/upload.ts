import "server-only";
import { z } from "zod";
import type { Actor } from "@/lib/policy";
import { inArabic, problemOf } from "@/lib/problem";
import { activeUser } from "./auth/session";
import { MAX_FILE_BYTES, type Upload } from "./domain/files";
import { DomainError } from "./errors";

const refuse = (error: string, status: number) => Response.json({ error }, { status });

/** The fields that travel next to the file, as JSON in one part of the form */
export function fieldsOf<S extends z.ZodType>(form: FormData, key: string, schema: S): z.output<S> {
  let json: unknown;
  try {
    json = JSON.parse(String(form.get(key)));
  } catch {
    throw new DomainError("راجع البيانات.");
  }
  const fields = schema.safeParse(json, { error: inArabic });
  if (!fields.success) throw new DomainError(problemOf(fields.error.issues));
  return fields.data;
}

/** The same guard for every upload, for a customer or in a conversation: signed in, a real id, and refused by size before reading it. */
export async function acceptUpload(
  request: Request,
  params: Promise<{ id: string }>,
  run: (actor: Actor, id: string, upload: Upload, form: FormData) => Promise<void>,
) {
  const user = await activeUser();
  if (!user) return refuse("سجّل دخولك الأول.", 401);
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return refuse("المكان ده مش موجود.", 404);
  // The form around the file adds a little.
  const length = Number(request.headers.get("content-length"));
  if (!length || length > MAX_FILE_BYTES + 20_000) return refuse("أقصى حجم للملف 20 ميجا.", 413);
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File)) return refuse("مفيش ملف.", 400);
  try {
    const upload = { name: file.name.slice(-200), content: new Uint8Array(await file.arrayBuffer()) };
    await run(user, id.data, upload, form);
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof DomainError) return refuse(error.message, 422);
    throw error;
  }
}
