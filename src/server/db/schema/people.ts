import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./columns";
import { invitationStatus, jobFunction, presence, userLevel, userStatus } from "./enums";

export const departments = pgTable("departments", {
  id: id(),
  key: text().notNull().unique(),
  name: text().notNull(),
  sort: integer().notNull().default(0),
});

export type UserPrefs = {
  morningSummary?: boolean;
  tourDone?: boolean;
  /** notifications on their devices outside working hours too (BR-30) */
  pushAnytime?: boolean;
};

/** `users`, `sessions`, `accounts`, `verifications` and `two_factors` are read and written by Better Auth. */
export const users = pgTable(
  "users",
  {
    id: id(),
    name: text().notNull(),
    email: text().notNull().unique(),
    emailVerified: boolean().notNull().default(false),
    twoFactorEnabled: boolean().notNull().default(false),
    image: text(),
    status: userStatus().notNull().default("pending"),
    level: userLevel().notNull().default("employee"),
    departmentId: uuid().references(() => departments.id),
    presence: presence().notNull().default("available"),
    prefs: jsonb().$type<UserPrefs>().notNull().default({}),
    approvedBy: uuid(),
    approvedAt: ts(),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.departmentId), index().on(t.status)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    token: text().notNull().unique(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    ipAddress: text(),
    userAgent: text(),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: id(),
    accountId: text().notNull(),
    providerId: text().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: ts(),
    refreshTokenExpiresAt: ts(),
    scope: text(),
    password: text(),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.userId)],
);

export const verifications = pgTable(
  "verifications",
  {
    id: id(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.identifier)],
);

/** The secret of somebody's authenticator app and their backup codes, both encrypted with AUTH_SECRET. */
export const twoFactors = pgTable("two_factors", {
  id: id(),
  userId: uuid()
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  secret: text().notNull(),
  backupCodes: text().notNull(),
  /** false until the first right code: only then does signing in ask for one */
  verified: boolean().notNull().default(false),
  failedVerificationCount: integer().notNull().default(0),
  lockedUntil: ts(),
});

/** Better Auth's rate limiter, kept in Postgres so limits survive restarts. */
export const rateLimits = pgTable("rate_limits", {
  id: id(),
  key: text().notNull().unique(),
  count: integer().notNull(),
  lastRequest: bigint({ mode: "number" }).notNull(),
});

/** One person can wear several hats. */
export const userFunctions = pgTable(
  "user_functions",
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    function: jobFunction().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.function] })],
);

export const invitations = pgTable(
  "invitations",
  {
    id: id(),
    email: text().notNull(),
    name: text().notNull(),
    departmentId: uuid()
      .notNull()
      .references(() => departments.id),
    functions: jobFunction().array().notNull(),
    status: invitationStatus().notNull().default("pending"),
    invitedBy: uuid()
      .notNull()
      .references(() => users.id),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    acceptedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("invitations_one_pending_per_email").on(t.email).where(sql`${t.status} = 'pending'`),
    check("invitations_email_lowercase", sql`${t.email} = lower(${t.email})`),
  ],
);

export const leaves = pgTable(
  "leaves",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startsOn: date().notNull(),
    endsOn: date().notNull(),
    substituteId: uuid().references(() => users.id),
    note: text(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId, t.startsOn), check("leaves_range", sql`${t.endsOn} >= ${t.startsOn}`)],
);
