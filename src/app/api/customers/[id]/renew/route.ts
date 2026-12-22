import { renewalSchema } from "@/features/pipeline/schema";
import { renewSubscription } from "@/server/domain/subscriptions";
import { acceptUpload, fieldsOf } from "@/server/upload";

export const POST = (request: Request, { params }: RouteContext<"/api/customers/[id]/renew">) =>
  acceptUpload(request, params, (actor, customerId, receipt, form) =>
    renewSubscription(actor, { customerId, ...fieldsOf(form, "deal", renewalSchema) }, receipt),
  );
