import { and, asc, desc, eq, gt, gte, inArray, isNotNull, lte, ne, sql } from "drizzle-orm";
import { cairoDay } from "@/lib/dates";
import { type JobFunction, type Level, SLOT } from "@/lib/labels";
import type { Presence } from "@/lib/needs";
import { customers as countCustomers } from "@/lib/plural";
import { type Actor, can } from "@/lib/policy";
import { fits } from "@/lib/share";
import { db, type Tx } from "../db";
import { departments, invitations, leaves, sessions, type UserPrefs, userFunctions, users } from "../db/schema";
import { env } from "../env";
import { assertCan, DomainError } from "../errors";
import { recordEvent } from "../events/record";
import { announce } from "../live";
import { sendLetter } from "../mail";
import { awayToday, standInsToday } from "./leaves";
import { held } from "./team";
import { leave } from "./time";

export const isCompanyEmail = (email: string) => email.toLowerCase().endsWith(`@${env.COMPANY_EMAIL_DOMAIN}`);

export const listDepartments = () => db.select().from(departments).orderBy(asc(departments.sort));

/** One person as lib/policy.ts knows them, or null. Whatever they may do follows from this. */
export async function actorOf(userId: string): Promise<Actor | null> {
  const [[user], functions, standIns] = await Promise.all([
    db.select().from(users).where(eq(users.id, userId)),
    db.select().from(userFunctions).where(eq(userFunctions.userId, userId)),
    standInsToday(),
  ]);
  if (!user) return null;
  const { id, name, email, status, level, departmentId } = user;
  const covers = standIns.filter((s) => s.substituteId === id).map((s) => s.userId);
  const theirs = covers.length
    ? await db
        .selectDistinct({ function: userFunctions.function })
        .from(userFunctions)
        .where(inArray(userFunctions.userId, covers))
    : [];
  return {
    id,
    name,
    email,
    status,
    level,
    departmentId,
    functions: functions.map((f) => f.function),
    covers,
    coverFunctions: theirs.map((f) => f.function),
    twoFactor: user.twoFactorEnabled,
  };
}

/** Everyone who works here, and whoever used to. An applicant who was turned down was never one of them. */
export async function listMembers(actor: Actor) {
  assertCan(actor, "team.read");
  const rows = await db.query.users.findMany({
    columns: {
      id: true,
      name: true,
      email: true,
      level: true,
      departmentId: true,
      status: true,
      twoFactorEnabled: true,
    },
    where: and(
      ne(users.status, "pending"),
      isNotNull(users.approvedAt),
      actor.level === "gm" ? undefined : eq(users.departmentId, actor.departmentId ?? actor.id),
    ),
    orderBy: [asc(users.status), asc(users.name)],
  });
  const [functions, away] = await Promise.all([db.select().from(userFunctions), awayToday()]);
  return rows.map((u) => ({
    ...u,
    functions: functions.filter((f) => f.userId === u.id).map((f) => f.function),
    away: away.some((a) => a.userId === u.id),
    /** Hints for the buttons. Each change is checked again. */
    may: { manage: can(actor, "user.manage", u), promote: can(actor, "user.promote", u) },
  }));
}
export type Member = Awaited<ReturnType<typeof listMembers>>[number];

const same = (a: JobFunction[], b: JobFunction[]) => [...a].sort().join() === [...b].sort().join();
export type MemberChange = {
  userId: string;
  level: Level;
  departmentId: string | null;
  functions: JobFunction[];
};
/** Applies from the person's next click: the session reads level and roles from the database every time. */
export async function updateMember(actor: Actor, input: MemberChange) {
  const { userId, level, functions } = input;
  // The general manager belongs to all of them.
  const departmentId = level === "gm" ? null : input.departmentId;
  if (level !== "gm" && !departmentId) throw new DomainError("اختار القسم.");
  await db.transaction(async (tx) => {
    const [person] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (person?.status !== "active") throw new DomainError("الموظف ده مش مفعّل.");
    assertCan(actor, "user.manage", person);
    const moved = person.level !== level || person.departmentId !== departmentId;
    if (moved) assertCan(actor, "user.promote", person);
    const before = (await tx.select().from(userFunctions).where(eq(userFunctions.userId, userId))).map(
      (f) => f.function,
    );
    const work = await held(tx, userId);
    // Work stays with somebody who may do it.
    const orphan = work.slots.find((s) => !fits({ functions }, s.slot));
    if (orphan) {
      const n = new Set(work.slots.filter((s) => s.slot === orphan.slot).map((s) => s.id)).size;
      throw new DomainError(`${person.name} ${SLOT[orphan.slot]} عند ${countCustomers(n)}. وزّع شغله الأول.`);
    }
    if (moved && person.departmentId !== departmentId && work.slots.length) {
      const n = new Set(work.slots.map((s) => s.id)).size;
      throw new DomainError(`${person.name} معاه ${countCustomers(n)} في قسمه الحالي. وزّع شغله الأول.`);
    }
    const names = await tx.select().from(departments);
    const called = (id: string | null) => names.find((d) => d.id === id)?.name ?? null;
    if (departmentId && !called(departmentId)) throw new DomainError("القسم ده مش موجود.");
    await tx.update(users).set({ level, departmentId }).where(eq(users.id, userId));
    if (!same(before, functions)) {
      await tx.delete(userFunctions).where(eq(userFunctions.userId, userId));
      if (functions.length) await tx.insert(userFunctions).values(functions.map((f) => ({ userId, function: f })));
    }
    const changes = {
      ...(person.level !== level && { level: { from: person.level, to: level } }),
      ...(person.departmentId !== departmentId && {
        department: { from: called(person.departmentId), to: called(departmentId) },
      }),
      ...(!same(before, functions) && { functions: { from: before, to: functions } }),
    };
    if (!Object.keys(changes).length) return;
    await recordEvent(tx, { type: "user.updated", actorId: actor.id, data: { userId, name: person.name, ...changes } });
  });
}

/** Out of the system at once. Never while customers would be left with somebody who cannot get in. */
export async function disableMember(actor: Actor, userId: string) {
  await db.transaction(async (tx) => {
    const [person] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (person?.status !== "active") throw new DomainError("الحساب ده موقوف خلاص.");
    assertCan(actor, "user.manage", person);
    const n = new Set((await held(tx, userId)).slots.map((s) => s.id)).size;
    if (n) throw new DomainError(`${person.name} لسه معاه ${countCustomers(n)}. وزّع شغله الأول.`);
    // Without them, whoever is on leave would have customers and nobody to see to them.
    const [covered] = await tx
      .select({ name: users.name })
      .from(leaves)
      .innerJoin(users, eq(users.id, leaves.userId))
      .where(and(eq(leaves.substituteId, userId), gte(leaves.endsOn, cairoDay())))
      .orderBy(asc(leaves.startsOn));
    if (covered) {
      throw new DomainError(`${person.name} بديل ${covered.name} في الإجازة. غيّر البديل من صفحة الإجازات الأول.`);
    }
    await leave(tx, userId);
    await tx.update(users).set({ status: "disabled" }).where(eq(users.id, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await recordEvent(tx, { type: "user.disabled", actorId: actor.id, data: { userId, name: person.name } });
  });
}
export async function enableMember(actor: Actor, userId: string) {
  await db.transaction(async (tx) => {
    const [person] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (person?.status !== "disabled" || !person.approvedAt) throw new DomainError("الحساب ده مش موقوف.");
    assertCan(actor, "user.manage", person);
    await tx.update(users).set({ status: "active" }).where(eq(users.id, userId));
    await recordEvent(tx, { type: "user.enabled", actorId: actor.id, data: { userId, name: person.name } });
  });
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
export const acceptInvitation = (userId: string) => db.transaction((tx) => join(tx, userId));
async function join(tx: Tx, userId: string) {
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
}

export const INVITED_FOR_DAYS = 7;
const inTime = () => new Date(Date.now() + INVITED_FOR_DAYS * 86_400_000);
type Invited = Pick<typeof invitations.$inferSelect, "name" | "email">;
/** false: the invitation stands, but the letter did not leave. */
async function sendInvitation(actor: Actor, { name, email }: Invited, back = false): Promise<boolean> {
  try {
    await sendLetter({
      to: email,
      subject: "دعوة للانضمام لفريق عبدالله بخيت",
      heading: `أهلًا ${name}`,
      ...(back
        ? {
            body: `${actor.name} دعاك تنضم لسيستم الشركة. حسابك اللي عملته بالبريد ده اتفتح، ادخل بكلمة المرور بتاعتك.`,
            button: "ادخل",
            url: `${env.APP_URL}/login`,
            footer: "لو نسيت كلمة المرور، اعمل واحدة جديدة من صفحة الدخول.",
          }
        : {
            body: `${actor.name} دعاك تنضم لسيستم الشركة. اعمل حسابك بنفس البريد ده، أكّده، وهتدخل على طول.`,
            button: "اعمل حسابك",
            url: `${env.APP_URL}/login?${new URLSearchParams({ join: name, email })}`,
            footer: `الدعوة شغالة ${INVITED_FOR_DAYS} أيام. لو مش متوقّع الرسالة دي، تجاهلها.`,
          }),
    });
    return true;
  } catch (error) {
    console.error("[mail]", error);
    return false;
  }
}

export async function listInvitations(actor: Actor) {
  assertCan(actor, "team.read");
  return db
    .select({
      id: invitations.id,
      name: invitations.name,
      email: invitations.email,
      status: invitations.status,
      functions: invitations.functions,
      department: departments.name,
      by: users.name,
      createdAt: invitations.createdAt,
      expiresAt: invitations.expiresAt,
      acceptedAt: invitations.acceptedAt,
    })
    .from(invitations)
    .innerJoin(departments, eq(departments.id, invitations.departmentId))
    .innerJoin(users, eq(users.id, invitations.invitedBy))
    .where(actor.level === "gm" ? undefined : eq(invitations.departmentId, actor.departmentId ?? actor.id))
    .orderBy(sql`${invitations.status} <> 'pending'`, desc(invitations.createdAt))
    .limit(100);
}
export type InvitationRow = Awaited<ReturnType<typeof listInvitations>>[number];

/** An invitation lets somebody in without an approval, so it takes whoever could have given one. */
function mayVouch(actor: Actor, email: string) {
  if (!can(actor, "user.approve", { isCompanyEmail: isCompanyEmail(email), emailVerified: true }))
    throw new DomainError("البريد ده مش من بريد الشركة، فالمدير العام بس يقدر يدعي صاحبه.");
}
export type NewInvitation = { name: string; email: string; departmentId: string; functions: JobFunction[] };
/** Always as "employee". Whoever proves the address is theirs is in without waiting for an approval. */
export async function invite(actor: Actor, input: NewInvitation) {
  assertCan(actor, "user.invite", { departmentId: input.departmentId });
  const email = input.email.toLowerCase();
  mayVouch(actor, email);
  const back = await db.transaction(async (tx) => {
    const [known] = await tx.select().from(users).where(eq(users.email, email)).for("update");
    if (known?.status === "pending")
      throw new DomainError(`${known.name} عمل حساب خلاص، ومستني موافقتك في «الموظفين».`);
    // Somebody whose request was refused: inviting them takes that back.
    const refused = known?.status === "disabled" && !known.approvedAt;
    if (known && !refused) throw new DomainError(`البريد ده متسجّل باسم ${known.name}.`);
    // One that ran out but was not marked yet would block the new one.
    await tx
      .update(invitations)
      .set({ status: "expired" })
      .where(
        and(eq(invitations.email, email), eq(invitations.status, "pending"), lte(invitations.expiresAt, new Date())),
      );
    const made = await tx
      .insert(invitations)
      .values({ ...input, email, invitedBy: actor.id, expiresAt: inTime() })
      .onConflictDoNothing()
      .returning();
    if (!made.length) throw new DomainError("البريد ده معاه دعوة شغالة. ابعتها تاني من القايمة.");
    await recordEvent(tx, { type: "user.invited", actorId: actor.id, data: { name: input.name, email } });
    if (!known) return false;
    // They proved the address is theirs before they were refused, so they are in.
    await tx.update(users).set({ status: "pending" }).where(eq(users.id, known.id));
    await join(tx, known.id);
    return true;
  });
  return { sent: await sendInvitation(actor, { name: input.name, email }, back) };
}

const openInvitation = (id: string) => and(eq(invitations.id, id), inArray(invitations.status, ["pending", "expired"]));
/** Sends the letter again and starts the days over. */
export async function resendInvitation(actor: Actor, id: string) {
  const again = await db.transaction(async (tx) => {
    const [found] = await tx.select().from(invitations).where(openInvitation(id)).for("update");
    if (!found) throw new DomainError("الدعوة دي مش شغالة.");
    assertCan(actor, "user.invite", found);
    mayVouch(actor, found.email);
    const other = await tx.$count(
      invitations,
      and(eq(invitations.email, found.email), eq(invitations.status, "pending"), ne(invitations.id, id)),
    );
    if (other) throw new DomainError("البريد ده معاه دعوة أحدث.");
    const taken = await tx.$count(users, eq(users.email, found.email));
    if (taken) throw new DomainError("صاحب البريد ده عمل حساب خلاص.");
    await tx.update(invitations).set({ status: "pending", expiresAt: inTime() }).where(eq(invitations.id, id));
    return found;
  });
  return { sent: await sendInvitation(actor, again) };
}
export async function revokeInvitation(actor: Actor, id: string) {
  await db.transaction(async (tx) => {
    const [found] = await tx
      .select()
      .from(invitations)
      .where(and(eq(invitations.id, id), eq(invitations.status, "pending")))
      .for("update");
    if (!found) return;
    assertCan(actor, "user.invite", found);
    await tx.update(invitations).set({ status: "revoked" }).where(eq(invitations.id, id));
    const data = { name: found.name, email: found.email };
    await recordEvent(tx, { type: "invitation.revoked", actorId: actor.id, data });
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
/** What a person set for themselves */
export async function choicesOf(actor: Actor): Promise<{ presence: Presence; prefs: UserPrefs }> {
  const [me] = await db
    .select({ presence: users.presence, prefs: users.prefs })
    .from(users)
    .where(eq(users.id, actor.id));
  return { presence: me?.presence ?? "available", prefs: me?.prefs ?? {} };
}
export const setPrefs = (actor: Actor, prefs: UserPrefs) =>
  db
    .update(users)
    .set({ prefs: sql`${users.prefs} || ${JSON.stringify(prefs)}::jsonb` })
    .where(eq(users.id, actor.id));
