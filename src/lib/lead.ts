import { z } from "zod";

/** Forms send what was left empty as "", and the database refuses a zero character. Neither may lose a customer. */
const clean = (value: unknown) => (typeof value === "string" ? value.replaceAll("\0", "").trim() : value);
const text = (max: number) => z.preprocess(clean, z.string().min(1).max(max));
const maybe = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => clean(value) || undefined, schema.optional()).optional();
/** What the company website sends. README.md documents it for whoever builds the form. */
export const leadSchema = z.object({
  /** the business */
  name: z.preprocess(clean, z.string().min(2).max(120)),
  contactName: maybe(z.string().max(120)),
  phone: text(40),
  email: maybe(z.email()),
  /** the key or the name of one of our services */
  service: maybe(z.string().max(120)),
  branches: z
    .array(z.object({ name: text(120), city: maybe(z.string().max(80)) }))
    .max(100)
    .default([]),
  message: maybe(z.string().max(2000)),
});
export type Lead = z.output<typeof leadSchema>;

/** Stored requests are shown as far as they can be read, whatever version of the form sent them. */
export const storedLead = leadSchema.partial().catch({});
