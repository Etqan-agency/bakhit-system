import { z } from "zod";

/** A message without its room. With a file it travels as JSON next to it. */
export const messageFields = z.object({
  body: z.string().trim().max(4000, "الرسالة طويلة زيادة."),
  mentions: z.array(z.uuid()).max(100),
  replyToId: z.uuid().nullable(),
});
