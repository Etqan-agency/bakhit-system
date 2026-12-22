import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.url(),
  APP_URL: z.url(),
  AUTH_SECRET: z.string().min(32),
  COMPANY_EMAIL_DOMAIN: z.string().toLowerCase(),
  SMTP_URL: z.url(),
  MAIL_FROM: z.string(),
  /** Uploaded files. In production a mounted volume that is part of the backup. */
  STORAGE_DIR: z.string().default("./storage"),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`Invalid environment. Check .env against .env.example:\n${z.prettifyError(parsed.error)}`);
}
export const env = parsed.data;
