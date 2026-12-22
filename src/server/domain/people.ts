import { and, asc, desc, eq, gt, lte } from "drizzle-orm";
import type { JobFunction } from "@/lib/labels";
import type { Presence } from "@/lib/needs";
import type { Actor } from "@/lib/policy";
import { db } from "../db";
import { departments, invitations, sessions, userFunctions, users } from "../db/schema";
import { env } from "../env";
import { assertCan, DomainError } from "../errors";
import { recordEvent } from "../events/record";
import { announce } from "../live";

export const isCompanyEmail = (email: string) => email.toLowerCase().endsWith(`@${env.COMPANY_EMAIL_DOMAIN}`);

export const listDepartments = () => db.select().from(departments).orderBy(asc(departments.sort));

export async function listMembers(actor: Actor) {
  assertCan(actor, "team.read");
  const rows = await db.query.users.findMany({
    columns: { id: true, name: true, email: true, level: true, departmentId: true, status: true },
    where:
      actor.level === "gm"
        ? eq(users.status, "active")
        : and(eq(users.status, "active"), eq(users.departmentId, actor.departmentId ?? actor.id)),
    orderBy: asc(users.name),
  });
  const functions = await db.select().from(userFunctions);
  return rows.map((u) => ({ ...u, functions: functions.filter((f) => f.userId === u.id).map((f) => f.function) }));
}

export async function listApplicants(actor: Actor) {
  assertCan(actor, "team.read");
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      emailVerified: users.emailVerified,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.status, "pending"))
    .orderBy(desc(users.createdAt));
  return rows.map((u) => ({ ...u, isCompanyEmail: isCompanyEmail(u.email) }));
}

/** Locks the applicant so two managers deciding at once cannot both succeed. */
async function decide(
  actor: Actor,
  userId: string,
  run: (
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    applicant: { id: string; name: string },
  ) => Promise<void>,
) {
  await db.transaction(async (tx) => {
    const [applicant] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (applicant?.status !== "pending") throw new DomainError("الطلب ده اتبتّ فيه خلاص.");
    assertCan(actor, "user.approve", {
      isCompanyEmail: isCompanyEmail(applicant.email),
      emailVerified: applicant.emailVerified,
    });
    await run(tx, applicant);
  });
}

export async function approveApplicant(
  actor: Actor,
  input: { userId: string; departmentId: string; functions: JobFunction[] },
) {
  if (actor.level !== "gm" && input.departmentId !== actor.departmentId) {
    throw new DomainError("تقدر تضم موظفين لقسمك بس.");
  }
  await decide(actor, input.userId, async (tx, applicant) => {
    await tx
      .update(users)
      .set({ status: "active", departmentId: input.departmentId, approvedBy: actor.id, approvedAt: new Date() })
      .where(eq(users.id, applicant.id));
    await tx.insert(userFunctions).values(input.functions.map((f) => ({ userId: applicant.id, function: f })));
    await recordEvent(tx, {
      type: "user.approved",
      actorId: actor.id,
      data: { userId: applicant.id, name: applicant.name },
    });
  });
}

export async function rejectApplicant(actor: Actor, userId: string) {
  await decide(actor, userId, async (tx, applicant) => {
    await tx.update(users).set({ status: "disabled" }).where(eq(users.id, applicant.id));
    await tx.delete(sessions).where(eq(sessions.userId, applicant.id));
    await recordEvent(tx, {
      type: "user.rejected",
      actorId: actor.id,
      data: { userId: applicant.id, name: applicant.name },
    });
  });
}

/** Runs once an address is verified, so nobody gets in by typing an invited address they don't own. */
export async function acceptInvitation(userId: string) {
  await db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (user?.status !== "pending" || !user.emailVerified) return;
    const [invitation] = await tx
      .update(invitations)
      .set({ status: "accepted", acceptedAt: new Date() })
      .where(
        and(
          eq(invitations.email, user.email.toLowerCase()),
          eq(invitations.status, "pending"),
          gt(invitations.expiresAt, new Date()),
        ),
      )
      .returning();
    if (!invitation) return;
    await tx
      .update(users)
      .set({
        status: "active",
        departmentId: invitation.departmentId,
        approvedBy: invitation.invitedBy,
        approvedAt: new Date(),
      })
      .where(eq(users.id, user.id));
    if (invitation.functions.length) {
      await tx.insert(userFunctions).values(invitation.functions.map((f) => ({ userId: user.id, function: f })));
    }
    await recordEvent(tx, {
      type: "user.joined_by_invitation",
      actorId: user.id,
      data: { userId: user.id, name: user.name },
    });
  });
}

export async function expireInvitations(now = new Date()) {
  const rows = await db
    .update(invitations)
    .set({ status: "expired" })
    .where(and(eq(invitations.status, "pending"), lte(invitations.expiresAt, now)))
    .returning({ id: invitations.id });
  return rows.length;
}

/** "حالتي": colleagues see it next to the name, and "do not disturb" quiets the bell. */
export const setPresence = (actor: Actor, presence: Presence) =>
  db.transaction(async (tx) => {
    await tx.update(users).set({ presence }).where(eq(users.id, actor.id));
    await announce(tx, { k: "change" });
  });
export const presenceOf = async (actor: Actor): Promise<Presence> => {
  const [me] = await db.select({ presence: users.presence }).from(users).where(eq(users.id, actor.id));
  return me?.presence ?? "available";
};
