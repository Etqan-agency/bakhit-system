import { wonSchema } from "@/features/pipeline/schema";
import { winDeal } from "@/server/domain/sales";
import { DomainError } from "@/server/errors";
import { acceptUpload } from "@/server/upload";

/** Not a server action, because those are limited to 1 MB and a receipt is a photo. */
export const POST = (request: Request, { params }: RouteContext<"/api/customers/[id]/win">) =>
  acceptUpload(request, params, async (actor, customerId, receipt, form) => {
    let json: unknown;
    try {
      json = JSON.parse(String(form.get("deal")));
    } catch {
      throw new DomainError("راجع البيانات.");
    }
    const deal = wonSchema.safeParse(json);
    if (!deal.success) throw new DomainError(deal.error.issues[0]?.message ?? "راجع البيانات.");
    await winDeal(actor, { customerId, ...deal.data }, receipt);
  });
