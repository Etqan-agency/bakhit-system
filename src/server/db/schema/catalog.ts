import { sql } from "drizzle-orm";
import { boolean, check, integer, jsonb, pgTable, text } from "drizzle-orm/pg-core";
import { id } from "./columns";

/** Everything here is edited from the settings screen, not from code. */
const entry = () => ({
  id: id(),
  name: text().notNull(),
  sort: integer().notNull().default(0),
  active: boolean().notNull().default(true),
});

export const services = pgTable("services", { ...entry(), key: text().notNull().unique() });

export const plans = pgTable(
  "plans",
  { ...entry(), key: text().notNull().unique(), /** null = one-time service, no subscription */ months: integer() },
  (t) => [check("plans_months_positive", sql`${t.months} is null or ${t.months} > 0`)],
);

export const taskTemplates = pgTable("task_templates", entry());
export const requirementTemplates = pgTable("requirement_templates", {
  ...entry(),
  perBranch: boolean().notNull().default(false),
});
export const lostReasons = pgTable("lost_reasons", entry());

/** Single values such as `follow_up_after_days`. Typed and defaulted in server/domain/settings.ts. */
export const settings = pgTable("settings", { key: text().primaryKey(), value: jsonb().notNull() });
