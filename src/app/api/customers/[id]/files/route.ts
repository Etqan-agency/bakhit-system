import { addFile } from "@/server/domain/files";
import { acceptUpload } from "@/server/upload";

export const POST = (request: Request, { params }: RouteContext<"/api/customers/[id]/files">) =>
  acceptUpload(request, params, (actor, customerId, upload, form) =>
    addFile(actor, customerId, { ...upload, receipt: form.get("receipt") === "1" }),
  );
