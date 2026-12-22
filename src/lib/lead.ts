import { z } from "zod";

const text = (max: number) => z.string().trim().min(1).max(max);
/** What the company website sends. README.md documents it for whoever builds the form. */
export const leadSchema = z.object({
  /** the business */
  name: text(120).min(2),
  contactName: text(120).optional(),
  phone: text(40),
  email: z.email().optional(),
  /** the key or the name of one of our services */
  service: text(120).optional(),
  branches: z
    .array(z.object({ name: text(120), city: text(80).optional() }))
    .max(100)
    .default([]),
  message: text(2000).optional(),
});
export type Lead = z.output<typeof leadSchema>;

/** Stored requests are shown as far as they can be read, whatever version of the form sent them. */
export const storedLead = leadSchema.partial().catch({});
