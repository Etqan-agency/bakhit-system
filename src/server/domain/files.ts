import { desc, eq } from "drizzle-orm";
import type { Actor } from "@/lib/policy";
import { db } from "../db";
import { deals, files } from "../db/schema";
import { DomainError } from "../errors";
import { recordEvent } from "../events/record";
import { discard, store } from "../storage";
import { canRead } from "./customer-file";
import { changeCustomer } from "./customers";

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

type Upload = { name: string; content: Uint8Array /** the payment receipt of the current deal */; receipt: boolean };

export async function addFile(actor: Actor, customerId: string, { name, content, receipt }: Upload) {
  const mime = MIME[name.split(".").pop()?.toLowerCase() ?? ""];
  if (!mime) throw new DomainError("النوع ده مش مدعوم. ارفع صورة أو PDF أو Word أو Excel أو ZIP.");
  if (!content.length) throw new DomainError("الملف فاضي.");
  if (content.length > MAX_FILE_BYTES) throw new DomainError("أقصى حجم للملف 20 ميجا.");
  let storageKey: string | undefined;
  try {
    await changeCustomer(actor, customerId, "customer.update", async (tx) => {
      storageKey = await store(content);
      const [file] = await tx
        .insert(files)
        .values({ customerId, storageKey, name, mime, size: content.length, uploadedBy: actor.id })
        .returning();
      if (receipt && file) {
        const [deal] = await tx
          .select()
          .from(deals)
          .where(eq(deals.customerId, customerId))
          .orderBy(desc(deals.createdAt))
          .limit(1);
        if (deal?.column !== "won") throw new DomainError("الإيصال بيتسجّل على صفقة رابحة.");
        await tx.update(deals).set({ receiptFileId: file.id }).where(eq(deals.id, deal.id));
      }
      const type = receipt ? "deal.receipt_added" : "file.added";
      await recordEvent(tx, { type, actorId: actor.id, customerId, data: { name } });
    });
  } catch (error) {
    // The row was rolled back, so the bytes would be orphaned.
    if (storageKey) await discard(storageKey);
    throw error;
  }
}

export async function findFile(actor: Actor, fileId: string) {
  const file = await db.query.files.findFirst({ where: eq(files.id, fileId) });
  return file?.customerId && (await canRead(actor, file.customerId)) ? file : null;
}
