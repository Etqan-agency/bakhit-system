import { type SQL, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./columns";
import { customers, files } from "./customers";
import { noteKind, roomKind } from "./enums";
import { users } from "./people";

/** Every customer has a room from the moment it exists: a trigger in the migration opens it. */
export const rooms = pgTable(
  "rooms",
  {
    id: id(),
    kind: roomKind().notNull(),
    name: text(),
    customerId: uuid().references(() => customers.id),
    /** Both user ids in order, so two people share one private room */
    directKey: text().unique("rooms_direct_key_unique"),
    createdBy: uuid().references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("rooms_one_per_customer").on(t.customerId).where(sql`${t.kind} = 'customer'`),
    uniqueIndex("rooms_one_for_announcements").on(t.kind).where(sql`${t.kind} = 'announcements'`),
  ],
);

/** In a customer's room these follow `customer_owners` through a trigger. Never write them for one by hand. */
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

/**
 * How far a substitute has read the rooms of the colleague on leave. Not in `room_members`: they are no member,
 * and the colleague finds what is new to them when they are back.
 */
export const standInReads = pgTable(
  "stand_in_reads",
  {
    roomId: uuid()
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lastReadAt: ts().notNull(),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.userId] })],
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
    /** Only announcements have replies */
    replyToId: uuid().references((): AnyPgColumn => messages.id, { onDelete: "cascade" }),
    /** Empty when the message is only a file, or was removed */
    body: text().notNull(),
    bodySearch: text().generatedAlwaysAs((): SQL => sql`ar_normalize(${messages.body})`),
    editedAt: ts(),
    /** BR-27: the row stays to say so, what was written in it does not */
    removedAt: ts(),
    removedBy: uuid().references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.roomId, t.createdAt.desc()),
    index("messages_body_trgm").using("gin", t.bodySearch.op("gin_trgm_ops")),
    check("messages_removed_is_empty", sql`${t.removedAt} is null or (${t.body} = '' and ${t.removedBy} is not null)`),
  ],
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
    /** When the bell rang for it */
    firedAt: ts(),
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
    /** Stable key of what was put off: `<kind>:<id>` of a need or of work on the board, `now:<key>` for a suggestion that was not useful, or `morning` for the summary */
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
