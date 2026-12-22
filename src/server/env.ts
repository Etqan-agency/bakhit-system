import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.url(),
  APP_URL: z.url(),
  AUTH_SECRET: z.string().min(32),
  COMPANY_EMAIL_DOMAIN: z.string().toLowerCase(),
  SMTP_URL: z.url(),
  MAIL_FROM: z.string(),
  /** What the website sends with each request form. Without it the endpoint stays closed. */
  LEADS_TOKEN: z.string().min(24).or(z.literal("")).optional(),
  /** Uploaded files. In production a mounted volume that is part of the backup. */
  STORAGE_DIR: z.string().default("./storage"),
  /** Where the server keeps its backups. Only the worker there has it, to notice when they stop. */
  BACKUP_DIR: z.string().optional(),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`Invalid environment. Check .env against .env.example:\n${z.prettifyError(parsed.error)}`);
}
export const env = parsed.data;
