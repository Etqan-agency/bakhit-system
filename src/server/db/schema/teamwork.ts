import { sql } from "drizzle-orm";
import { boolean, index, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./columns";
import { customers, files } from "./customers";
import { noteKind, roomKind } from "./enums";
import { users } from "./people";

export const rooms = pgTable(
  "rooms",
  {
    id: id(),
    kind: roomKind().notNull(),
    name: text(),
    customerId: uuid().references(() => customers.id),
    createdBy: uuid().references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("rooms_one_per_customer").on(t.customerId).where(sql`${t.kind} = 'customer'`)],
);

export const roomMembers = pgTable(
  "room_members",
  {
    roomId: uuid()
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** BR-15: true for a previous owner after handover */
    readOnly: boolean().notNull().default(false),
    lastReadAt: ts(),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.userId] }), index().on(t.userId)],
);

export const messages = pgTable(
  "messages",
  {
    id: id(),
    roomId: uuid()
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    authorId: uuid()
      .notNull()
      .references(() => users.id),
    replyToId: uuid(),
    body: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.roomId, t.createdAt.desc())],
);

export const messageFiles = pgTable(
  "message_files",
  {
    messageId: uuid()
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    fileId: uuid()
      .notNull()
      .references(() => files.id),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.fileId] })],
);

export const messageMentions = pgTable(
  "message_mentions",
  {
    messageId: uuid()
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.userId] }), index().on(t.userId)],
);

export const announcementAcks = pgTable(
  "announcement_acks",
  {
    messageId: uuid()
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    at: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.userId] })],
);

/** Internal by definition (BR-17): no customer-facing query may read this table. */
export const employeeNotes = pgTable(
  "employee_notes",
  {
    id: id(),
    customerId: uuid().references(() => customers.id),
    fromUserId: uuid()
      .notNull()
      .references(() => users.id),
    toUserId: uuid()
      .notNull()
      .references(() => users.id),
    kind: noteKind().notNull(),
    body: text().notNull(),
    reply: text(),
    repliedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.toUserId, t.createdAt.desc()), index().on(t.customerId)],
);

export const reminders = pgTable(
  "reminders",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    customerId: uuid()
      .notNull()
      .references(() => customers.id),
    note: text(),
    remindAt: timestamp({ withTimezone: true }).notNull(),
    doneAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId, t.remindAt)],
);

export const snoozes = pgTable(
  "snoozes",
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Stable key of a board item, e.g. `unowned:operations:<customerId>` */
    itemKey: text().notNull(),
    until: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.itemKey] })],
);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text().notNull(),
    customerId: uuid().references(() => customers.id),
    data: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    /** Gets through "do not disturb" */
    important: boolean().notNull().default(false),
    readAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId, t.createdAt.desc())],
);

export const savedViews = pgTable("saved_views", {
  id: id(),
  userId: uuid()
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  page: text().notNull(),
  name: text().notNull(),
  query: text().notNull(),
  createdAt: createdAt(),
});
