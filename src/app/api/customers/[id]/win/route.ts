import { wonSchema } from "@/features/pipeline/schema";
import { winDeal } from "@/server/domain/sales";
import { acceptUpload, fieldsOf } from "@/server/upload";

/** Not a server action, because those are limited to 1 MB and a receipt is a photo. */
export const POST = (request: Request, { params }: RouteContext<"/api/customers/[id]/win">) =>
  acceptUpload(request, params, (actor, customerId, receipt, form) =>
    winDeal(actor, { customerId, ...fieldsOf(form, "deal", wonSchema) }, receipt),
  );
