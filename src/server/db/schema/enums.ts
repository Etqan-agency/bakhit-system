import { pgEnum } from "drizzle-orm/pg-core";

export const userStatus = pgEnum("user_status", ["pending", "active", "disabled"]);
export const userLevel = pgEnum("user_level", ["gm", "dept_manager", "dept_viewer", "employee"]);
export const jobFunction = pgEnum("job_function", [
  "sales",
  "onboarding",
  "account_mgmt",
  "operations",
  "technical",
  "management",
  "collections",
]);
export const presence = pgEnum("presence", ["available", "busy", "dnd"]);
export const invitationStatus = pgEnum("invitation_status", ["pending", "accepted", "expired", "revoked"]);

export const customerStage = pgEnum("customer_stage", [
  "sales",
  "onboarding",
  "operations",
  "subscription",
  "one_time",
  "done",
]);
export const customerSource = pgEnum("customer_source", ["website", "referral", "social", "ads", "other"]);
export const ownerSlot = pgEnum("owner_slot", ["sales", "onboarding", "account_manager", "operations", "technical"]);

export const dealColumn = pgEnum("deal_column", ["new", "follow_up", "won", "lost"]);
export const activityType = pgEnum("activity_type", [
  "call",
  "meeting",
  "offer_sent",
  "management_review",
  "awaiting_signature",
  "awaiting_payment",
  "follow_up",
  "note",
]);
export const onboardingColumn = pgEnum("onboarding_column", [
  "awaiting_pickup",
  "in_progress",
  "awaiting_customer",
  "complete",
]);
export const issueType = pgEnum("issue_type", ["suspension", "verification", "duplicate"]);
export const issueStatus = pgEnum("issue_status", ["open", "in_progress", "solved"]);
export const renewalStatus = pgEnum("renewal_status", ["none", "followed_up", "refused", "renewed"]);
export const reportStatus = pgEnum("report_status", ["not_started", "ready", "in_review", "sent"]);
export const roomKind = pgEnum("room_kind", ["customer", "direct", "group", "announcements"]);
export const noteKind = pgEnum("note_kind", ["task", "alert", "question"]);
