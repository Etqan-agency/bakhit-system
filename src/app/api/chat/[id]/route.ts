import { messageFields } from "@/features/chat/schema";
import { sendMessage } from "@/server/domain/chat";
import { acceptUpload, fieldsOf } from "@/server/upload";

/** A message with a file */
export const POST = (request: Request, { params }: RouteContext<"/api/chat/[id]">) =>
  acceptUpload(request, params, (actor, roomId, upload, form) =>
    sendMessage(actor, { ...fieldsOf(form, "message", messageFields), roomId }, upload),
  );
