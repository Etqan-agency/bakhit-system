import { index, integer, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { createdAt, id } from "./columns";
import { sessions, users } from "./people";

/** A phone or a computer that asked to be told while the system is closed. It goes with the session it was asked in. */
export const pushDevices = pgTable(
  "push_devices",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sessionId: uuid()
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    /** Where its browser's own service takes messages for it, and the keys only that browser can read them with */
    endpoint: text().notNull().unique(),
    p256dh: text().notNull(),
    auth: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId), index().on(t.sessionId)],
);

/** What is on its way to somebody's devices. Only what it is about: the words are read when it leaves. */
export const pushes = pgTable(
  "pushes",
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** like the bell: `<kind>:<id>`, and `message:<id>` for a private conversation */
    itemKey: text().notNull(),
    dueAt: timestamp({ withTimezone: true }).notNull(),
    attempts: integer().notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.itemKey] }), index().on(t.dueAt)],
);
