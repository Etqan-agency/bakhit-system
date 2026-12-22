import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { lostReasons, plans, requirementTemplates, taskTemplates } from "./catalog";
import { createdAt, id, piasters, ts } from "./columns";
import { branches, customers, files } from "./customers";
import {
  activityType,
  dealColumn,
  issueStatus,
  issueType,
  onboardingColumn,
  renewalStatus,
  reportStatus,
} from "./enums";
import { users } from "./people";

export const deals = pgTable(
  "deals",
  {
    id: id(),
    customerId: uuid()
      .notNull()
      .references(() => customers.id),
    column: dealColumn().notNull().default("new"),
    planId: uuid().references(() => plans.id),
    value: piasters(),
    branchesCount: integer(),
    receiptFileId: uuid().references(() => files.id),
    paidOn: date(),
    lostReasonId: uuid().references(() => lostReasons.id),
    lostNote: text(),
    lastContactAt: ts(),
    needsFollowUp: boolean().notNull().default(false),
    closedAt: ts(),
    /** A renewal is a won deal of its own, so its payments are collected like any other. It never was on the sales board. */
    isRenewal: boolean().notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.customerId),
    index().on(t.column, t.closedAt),
    check("deals_value_not_negative", sql`${t.value} is null or ${t.value} >= 0`),
    // BR-02 at the storage level: a lost deal always says why.
    check("deals_lost_has_reason", sql`${t.column} <> 'lost' or ${t.lostReasonId} is not null`),
  ],
);

export const activities = pgTable(
  "activities",
  {
    id: id(),
    customerId: uuid()
      .notNull()
      .references(() => customers.id),
    dealId: uuid().references(() => deals.id),
    type: activityType().notNull(),
    body: text(),
    actorId: uuid().references(() => users.id),
    at: createdAt(),
  },
  (t) => [index().on(t.customerId, t.at.desc()), index().on(t.actorId, t.at.desc())],
);

/** The original website request, kept exactly as it arrived. */
export const webLeads = pgTable(
  "web_leads",
  {
    id: id(),
    customerId: uuid().references(() => customers.id),
    payload: jsonb().$type<Record<string, unknown>>().notNull(),
    receivedAt: createdAt(),
  },
  (t) => [index().on(t.customerId, t.receivedAt.desc())],
);

export const onboardings = pgTable(
  "onboardings",
  {
    id: id(),
    customerId: uuid()
      .notNull()
      .unique()
      .references(() => customers.id),
    column: onboardingColumn().notNull().default("awaiting_pickup"),
    waitingFor: text(),
    completedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.column)],
);

export const onboardingRequirements = pgTable(
  "onboarding_requirements",
  {
    id: id(),
    onboardingId: uuid()
      .notNull()
      .references(() => onboardings.id),
    templateId: uuid().references(() => requirementTemplates.id),
    branchId: uuid().references(() => branches.id),
    label: text().notNull(),
    receivedAt: ts(),
    receivedBy: uuid().references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.onboardingId)],
);

export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    customerId: uuid()
      .notNull()
      .references(() => customers.id),
    branchId: uuid().references(() => branches.id),
    templateId: uuid().references(() => taskTemplates.id),
    title: text().notNull(),
    assigneeId: uuid().references(() => users.id),
    dueOn: date(),
    doneAt: ts(),
    doneBy: uuid().references(() => users.id),
    createdBy: uuid().references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.customerId),
    index("tasks_open_by_assignee").on(t.assigneeId, t.dueOn).where(sql`${t.doneAt} is null`),
  ],
);

export const issues = pgTable(
  "issues",
  {
    id: id(),
    customerId: uuid()
      .notNull()
      .references(() => customers.id),
    type: issueType().notNull(),
    title: text().notNull(),
    specialistId: uuid().references(() => users.id),
    status: issueStatus().notNull().default("open"),
    solvedAt: ts(),
    reopenedCount: integer().notNull().default(0),
    raisedBy: uuid().references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.customerId), index().on(t.specialistId, t.status)],
);

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: id(),
    customerId: uuid()
      .notNull()
      .references(() => customers.id),
    planId: uuid()
      .notNull()
      .references(() => plans.id),
    value: piasters().notNull(),
    paidOn: date().notNull(),
    startsOn: date(),
    endsOn: date(),
    /** BR-06: set together with startsOn. After this only a documented exception changes the dates. */
    lockedAt: ts(),
    renewal: renewalStatus().notNull().default("none"),
    /** What the customer said about renewing, or why not */
    renewalNote: text(),
    renewalAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.customerId),
    index().on(t.endsOn),
    check("subscriptions_range", sql`${t.endsOn} is null or ${t.endsOn} > ${t.startsOn}`),
  ],
);

export const subscriptionExceptions = pgTable("subscription_exceptions", {
  id: id(),
  subscriptionId: uuid()
    .notNull()
    .references(() => subscriptions.id),
  before: jsonb().notNull(),
  after: jsonb().notNull(),
  reason: text().notNull(),
  approvedBy: uuid()
    .notNull()
    .references(() => users.id),
  at: createdAt(),
});

export const monthlyReports = pgTable(
  "monthly_reports",
  {
    id: id(),
    customerId: uuid()
      .notNull()
      .references(() => customers.id),
    /** First day of the month it covers */
    period: date().notNull(),
    status: reportStatus().notNull().default("not_started"),
    performance: text(),
    workDone: text(),
    recommendations: text(),
    writtenBy: uuid().references(() => users.id),
    reviewedBy: uuid().references(() => users.id),
    /** Why the account manager gave it back to operations */
    returnNote: text(),
    sentAt: ts(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex().on(t.customerId, t.period)],
);

export const instalments = pgTable(
  "instalments",
  {
    id: id(),
    dealId: uuid()
      .notNull()
      .references(() => deals.id),
    seq: integer().notNull(),
    amount: piasters().notNull(),
    dueOn: date().notNull(),
    remindedAt: ts(),
    remindedBy: uuid().references(() => users.id),
    receivedAt: ts(),
    confirmedBy: uuid().references(() => users.id),
    method: text(),
  },
  (t) => [
    uniqueIndex().on(t.dealId, t.seq),
    index("instalments_outstanding").on(t.dueOn).where(sql`${t.receivedAt} is null`),
    check("instalments_amount_positive", sql`${t.amount} > 0`),
  ],
);

/**
 * What passed its limit (BR-24), so that nobody is told twice. What is late is always read from the customers
 * themselves; this only remembers what was said, and when it was over.
 */
export const escalations = pgTable(
  "escalations",
  {
    id: id(),
    /** `<kind>:<id>` as in domain/deadlines.ts */
    key: text().notNull(),
    customerId: uuid()
      .notNull()
      .references(() => customers.id),
    /** whose managers it concerned at the time */
    departmentIds: uuid().array().notNull(),
    /** 1 = the manager knows, 2 = the general manager as well */
    level: integer().notNull(),
    raisedAt: ts().notNull(),
    resolvedAt: ts(),
  },
  (t) => [
    uniqueIndex("escalations_one_open").on(t.key).where(sql`${t.resolvedAt} is null`),
    index().on(t.resolvedAt),
    check("escalations_level", sql`${t.level} in (1, 2)`),
  ],
);
