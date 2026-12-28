import { and, eq } from "drizzle-orm";
import type { Actor } from "@/lib/policy";
import { db, type Tx } from "../db";
import { deals, files, messageFiles, messages, rooms } from "../db/schema";
import { DomainError } from "../errors";
import { recordEvent } from "../events/record";
import { discard, store } from "../storage";
import { canRead } from "./customer-file";
import { changeCustomer, currentDeal } from "./customers";
import { roomScope } from "./rooms";

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** Decided by the extension, never by what the browser claims. No SVG or HTML: those can run scripts. */
const MIME: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  zip: "application/zip",
};
export const opensInBrowser = (mime: string) => mime.startsWith("image/") || mime === "application/pdf";

export type Upload = { name: string; content: Uint8Array };
const typeOf = (name: string) => MIME[name.split(".").pop()?.toLowerCase() ?? ""];
/** A receipt is looked at, not kept as a parcel. */
export function mustShow({ name }: Upload) {
  if (!opensInBrowser(typeOf(name) ?? "")) throw new DomainError("إيصال الدفع لازم يبقى صورة أو PDF.");
}
type Stored = typeof files.$inferSelect;

type Fresh = Pick<Stored, "storageKey" | "name" | "mime" | "size">;
/** Keeps the bytes only if `save`, which writes the rows about them, succeeds. */
export async function keeping({ name, content }: Upload, save: (file: () => Promise<Fresh>) => Promise<void>) {
  const mime = typeOf(name);
  if (!mime) throw new DomainError("النوع ده مش مدعوم. ارفع صورة أو PDF أو Word أو Excel أو ZIP.");
  if (!content.length) throw new DomainError("الملف فاضي.");
  if (content.length > MAX_FILE_BYTES) throw new DomainError("أقصى حجم للملف 20 ميجا.");
  let storageKey: string | undefined;
  try {
    await save(async () => {
      storageKey = await store(content);
      return { storageKey, name, mime, size: content.length };
    });
  } catch (error) {
    // The row was rolled back, so the bytes would be orphaned.
    if (storageKey) await discard(storageKey);
    throw error;
  }
}

/** Stores a file for a customer together with whatever it proves: both happen or neither does. */
export const withUpload = (
  actor: Actor,
  customerId: string,
  upload: Upload,
  run: (tx: Tx, file: Stored) => Promise<void>,
  permission: "customer.update" | "account.manage" = "customer.update",
) =>
  keeping(upload, (fresh) =>
    changeCustomer(actor, customerId, permission, async (tx) => {
      const [file] = await tx
        .insert(files)
        .values({ ...(await fresh()), customerId, uploadedBy: actor.id })
        .returning();
      if (!file) throw new Error("Insert returned nothing.");
      await run(tx, file);
    }),
  );

/** `receipt`: the payment receipt of the current deal */
export async function addFile(actor: Actor, customerId: string, { receipt, ...upload }: Upload & { receipt: boolean }) {
  if (receipt) mustShow(upload);
  await withUpload(actor, customerId, upload, async (tx, file) => {
    if (receipt) {
      const deal = await currentDeal(tx, customerId);
      if (deal?.column !== "won") throw new DomainError("الإيصال بيتسجّل على صفقة رابحة.");
      await tx.update(deals).set({ receiptFileId: file.id }).where(eq(deals.id, deal.id));
    }
    const type = receipt ? "deal.receipt_added" : "file.added";
    await recordEvent(tx, { type, actorId: actor.id, customerId, data: { name: file.name } });
  });
}

export async function findFile(actor: Actor, fileId: string) {
  const file = await db.query.files.findFirst({ where: eq(files.id, fileId) });
  if (!file) return null;
  if (file.customerId && (await canRead(actor, file.customerId))) return file;
  // Sent in a conversation: whoever reads that conversation opens it, also after the customer moved on.
  const [sent] = await db
    .select({ id: rooms.id })
    .from(messageFiles)
    .innerJoin(messages, eq(messages.id, messageFiles.messageId))
    .innerJoin(rooms, eq(rooms.id, messages.roomId))
    .where(and(eq(messageFiles.fileId, fileId), await roomScope(actor)))
    .limit(1);
  return sent ? file : null;
}
