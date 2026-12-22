import { sql } from "drizzle-orm";
import { boolean, check, index, pgTable, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./columns";
import { customers } from "./customers";
import { users } from "./people";
import { tasks } from "./pipeline";

/** From starting work until leaving. A break is leaving and starting again, so a day may have several. */
export const shifts = pgTable(
  "shifts",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    startedAt: ts().notNull(),
    /** null = at work now */
    endedAt: ts(),
    /** BR-23: nobody said when it ended, so the system did. Until a manager looks at it. */
    forgotten: boolean().notNull().default(false),
    /** BR-22: whoever changed it, never the person themselves */
    correctedBy: uuid().references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    // BR-21
    uniqueIndex("shifts_one_open_per_person").on(t.userId).where(sql`${t.endedAt} is null`),
    index().on(t.userId, t.startedAt),
    index().on(t.startedAt),
    check("shifts_range", sql`${t.endedAt} > ${t.startedAt}`),
  ],
);

/** What the time went on: a customer, and maybe one task of theirs */
export const timeEntries = pgTable(
  "time_entries",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    customerId: uuid()
      .notNull()
      .references(() => customers.id),
    taskId: uuid().references(() => tasks.id, { onDelete: "set null" }),
    startedAt: ts().notNull(),
    /** null = running */
    endedAt: ts(),
  },
  (t) => [
    // BR-21
    uniqueIndex("time_entries_one_running_per_person").on(t.userId).where(sql`${t.endedAt} is null`),
    index().on(t.userId, t.startedAt),
    index().on(t.customerId),
    index().on(t.taskId),
    check("time_entries_range", sql`${t.endedAt} >= ${t.startedAt}`),
  ],
);
