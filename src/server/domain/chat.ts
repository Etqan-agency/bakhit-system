import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, ne, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { normalizeArabic } from "@/lib/arabic";
import { stillChangeable } from "@/lib/chat";
import { cairoDay } from "@/lib/dates";
import { daysBetween } from "@/lib/journey";
import { SLOT } from "@/lib/labels";
import type { Presence } from "@/lib/needs";
import { type Actor, can, standsFor } from "@/lib/policy";
import { type Db, db, type Tx } from "../db";
import {
  announcementAcks,
  customerOwners,
  customers,
  departments,
  files,
  leaves,
  messageFiles,
  messageMentions,
  messages,
  notifications,
  roomMembers,
  rooms,
  standInReads,
  users,
} from "../db/schema";
import { assertCan, DomainError } from "../errors";
import { recordEvent } from "../events/record";
import { announce } from "../live";
import { canRead, customerFile } from "./customer-file";
import { whoMay } from "./customers";
import { keeping, type Upload } from "./files";
import { notify } from "./notices";
import { tasksOf } from "./operations";
import { queueForAll, queuePushes } from "./push";
import { roomScope } from "./rooms";

const COMPANY = "إدارة عبدالله بخيت";
const ANNOUNCEMENTS = "إعلانات الإدارة";
const SENT_FILE = "بعت ملف";
const REMOVED = "رسالة اتمسحت";
/** What the bell says of a message */
export const excerpt = (body: string) => (body || SENT_FILE).slice(0, 160);
/** Rooms in the list. Older ones are found by searching. */
const LISTED = 150;

const mine = alias(roomMembers, "mine");
const otherMember = alias(roomMembers, "other_member");
const other = alias(users, "other");

/** The colleague on the other side of a private room */
const withOther = (actor: Actor) =>
  db
    .select({
      id: other.id,
      name: other.name,
      /** null once their account is switched off */
      presence: sql<Presence | null>`case when ${other.status} = 'active' then ${other.presence} end`.as(
        "other_presence",
      ),
    })
    .from(otherMember)
    .innerJoin(other, eq(other.id, otherMember.userId))
    .where(and(eq(otherMember.roomId, rooms.id), eq(rooms.kind, "direct"), ne(other.id, actor.id)))
    .limit(1)
    .as("with_other");
const titleOf = (room: { kind: Room["kind"]; name: string | null; customer: string | null; other: string | null }) =>
  room.kind === "announcements" ? ANNOUNCEMENTS : (room.customer ?? room.other ?? room.name ?? "محادثة");

type Room = typeof rooms.$inferSelect;

/**
 * From when on a room has news for this person; null when it has none to give. Members: since they last read it.
 * A substitute: what was said in the rooms of the colleague since the leave began, or since they read it themselves.
 */
const newsFrom = (actor: Actor) => {
  const own = sql`(select coalesce(own.last_read_at, '-infinity') from ${roomMembers} own
    where own.room_id = ${rooms.id} and own.user_id = ${actor.id} and not own.read_only)`;
  if (!actor.covers?.length) return own;
  const today = cairoDay();
  return sql`coalesce(${own}, (select greatest(min(l.starts_on::timestamp at time zone 'Africa/Cairo'),
      (select r.last_read_at from ${standInReads} r where r.room_id = ${rooms.id} and r.user_id = ${actor.id}))
    from ${leaves} l inner join ${roomMembers} away on away.user_id = l.user_id and not away.read_only
    where away.room_id = ${rooms.id} and ${rooms.kind} = 'customer' and l.substitute_id = ${actor.id}
      and l.starts_on <= ${today} and l.ends_on >= ${today}
    having count(*) > 0))`;
};

/** The conversations of the menu, the latest first. A manager's silent reading leaves no trace, so no count either. */
export async function roomsOf(actor: Actor, only?: SQL) {
  const partner = withOther(actor);
  const last = db
    .select({
      at: messages.createdAt,
      body: messages.body,
      authorId: messages.authorId,
      removed: isNotNull(messages.removedAt).mapWith(Boolean).as("removed"),
    })
    .from(messages)
    .where(eq(messages.roomId, rooms.id))
    .orderBy(desc(messages.createdAt))
    .limit(1)
    .as("last_message");
  const fresh = sql<number>`(case when ${rooms.kind} = 'announcements' then (
      select count(*) from ${messages} m where m.room_id = ${rooms.id} and m.reply_to_id is null
        and m.author_id <> ${actor.id} and m.removed_at is null and m.created_at > (select u.created_at from ${users} u where u.id = ${actor.id})
        and not exists (select 1 from ${announcementAcks} a where a.message_id = m.id and a.user_id = ${actor.id})
    ) else (
      select count(*) from ${messages} m where m.room_id = ${rooms.id} and m.author_id <> ${actor.id}
        and m.removed_at is null and m.created_at > ${newsFrom(actor)}
    ) end)::int`;
  const called = sql<boolean>`exists (select 1 from ${notifications} n where n.user_id = ${actor.id}
    and n.type = 'chat.mention' and n.read_at is null and n.data ->> 'roomId' = ${rooms.id}::text)`;
  const found = await db
    .select({
      id: rooms.id,
      kind: rooms.kind,
      name: rooms.name,
      customer: customers.name,
      other: partner.name,
      presence: partner.presence,
      member: isNotNull(mine.userId).mapWith(Boolean),
      at: last.at,
      body: last.body,
      removed: last.removed,
      author: users.name,
      authorId: last.authorId,
      unread: fresh,
      mentioned: called,
    })
    .from(rooms)
    .leftJoin(customers, eq(customers.id, rooms.customerId))
    .leftJoin(mine, and(eq(mine.roomId, rooms.id), eq(mine.userId, actor.id)))
    .leftJoinLateral(partner, sql`true`)
    .leftJoinLateral(last, sql`true`)
    // Joined here and not inside `last`: there it reads every message of every room before keeping one.
    .leftJoin(users, eq(users.id, last.authorId))
    .where(
      and(
        await roomScope(actor),
        // An empty room of a customer waits in the search. An empty private one is only on the desk of who opened it.
        only ??
          or(
            isNotNull(last.at),
            inArray(rooms.kind, ["group", "announcements"]),
            and(eq(rooms.kind, "direct"), eq(rooms.createdBy, actor.id)),
          ),
      ),
    )
    .orderBy(desc(eq(rooms.kind, "announcements")), desc(sql`coalesce(${last.at}, ${rooms.createdAt})`))
    .limit(LISTED);
  return found.map(({ name, customer, other, body, removed, author, authorId, ...room }) => ({
    ...room,
    title: titleOf({ kind: room.kind, name, customer, other }),
    preview:
      body === null
        ? null
        : `${authorId === actor.id ? "أنت: " : room.kind === "direct" || room.kind === "announcements" ? "" : `${author?.split(" ")[0]}: `}${removed ? REMOVED : body || SENT_FILE}`,
  }));
}
export type RoomRow = Awaited<ReturnType<typeof roomsOf>>[number];

/** Conversations with something new in them. Announcements are counted by the bell itself. */
export const unreadRooms = async (actor: Actor) =>
  db.$count(
    rooms,
    and(
      inArray(
        rooms.id,
        db
          .select({ id: roomMembers.roomId })
          .from(roomMembers)
          .where(and(inArray(roomMembers.userId, standsFor(actor)), eq(roomMembers.readOnly, false))),
      ),
      sql`exists (select 1 from ${messages} m where m.room_id = ${rooms.id} and m.author_id <> ${actor.id}
        and m.removed_at is null and m.created_at > ${newsFrom(actor)})`,
    ),
  );

export async function findRoom(actor: Actor, roomId: string) {
  const partner = withOther(actor);
  const [found] = await db
    .select({
      room: rooms,
      customer: customers.name,
      partner: { id: partner.id, name: partner.name, presence: partner.presence },
      member: mine.userId,
      readOnly: mine.readOnly,
    })
    .from(rooms)
    .leftJoin(customers, eq(customers.id, rooms.customerId))
    .leftJoin(mine, and(eq(mine.roomId, rooms.id), eq(mine.userId, actor.id)))
    .leftJoinLateral(partner, sql`true`)
    .where(and(eq(rooms.id, roomId), await roomScope(actor)));
  return found ?? null;
}

const active = (conn: Db) =>
  conn
    .select({ id: users.id, name: users.name, presence: users.presence })
    .from(users)
    .where(eq(users.status, "active"))
    .orderBy(asc(users.name));
const membersOf = (conn: Db, roomId: string) =>
  conn
    .select({ id: users.id, name: users.name, presence: users.presence, readOnly: roomMembers.readOnly })
    .from(roomMembers)
    .innerJoin(users, and(eq(users.id, roomMembers.userId), eq(users.status, "active")))
    .where(eq(roomMembers.roomId, roomId))
    .orderBy(asc(users.name));

/** Everyone who may read a room: whom a mention can reach, and whose screen follows it live. */
export async function readers(conn: Db, room: Pick<Room, "id" | "kind" | "customerId">) {
  if (room.kind === "announcements") return active(conn);
  const members = await membersOf(conn, room.id);
  const others = room.customerId ? await whoMay(conn, room.customerId, "customer.read") : [];
  return [...new Map([...members, ...others].map(({ id, name, presence }) => [id, { id, name, presence }])).values()];
}
export async function readersOf(roomId: string): Promise<Set<string>> {
  const room = await db.query.rooms.findFirst({ where: eq(rooms.id, roomId) });
  if (!room) return new Set();
  return new Set((await readers(db, room)).map((p) => p.id));
}

/**
 * Announcements: posting starts one, everybody may reply. A customer's room: whoever works on the customer now.
 * A private talk: as long as the other one can still read it.
 */
export async function mayPost(conn: Db, actor: Actor, room: Room, isReply: boolean) {
  if (room.kind === "announcements") return isReply || can(actor, "announcement.post");
  if (room.customerId) return (await whoMay(conn, room.customerId, "customer.update")).some((p) => p.id === actor.id);
  if (room.kind === "direct") return (await membersOf(conn, room.id)).some((p) => p.id !== actor.id);
  return true;
}

/**
 * BR-26: people change and take back their own words, for a day, where they may still write.
 * BR-27: the general manager takes out anybody's, except in a private talk, and rewrites nobody's.
 */
export function rightsOver(actor: Actor, room: Pick<Room, "kind">, m: typeof messages.$inferSelect, writes: boolean) {
  const own = m.authorId === actor.id && writes && stillChangeable(m.createdAt);
  return {
    edit: !m.removedAt && own,
    remove: !m.removedAt && (own || (room.kind !== "direct" && can(actor, "chat.moderate"))),
  };
}

/** One conversation with its latest messages, or null when it is not the actor's to read. */
export async function conversation(actor: Actor, roomId: string, { take, at }: { take: number; at?: string }) {
  const found = await findRoom(actor, roomId);
  if (!found) return null;
  const { room, partner } = found;
  const posts = room.kind === "announcements";
  const top = and(eq(messages.roomId, roomId), isNull(messages.replyToId));
  let limit = take;
  if (at) {
    // Far enough back to show the one that was searched for, with a little of what came before it.
    const wanted = sql`(select w.created_at from ${messages} w where w.id = ${at} and w.room_id = ${roomId})`;
    limit = Math.max(take, (await db.$count(messages, and(top, sql`${messages.createdAt} >= ${wanted}`))) + 10);
  }
  const page = await db
    .select()
    .from(messages)
    .where(top)
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(limit + 1);
  const older = page.length > limit;
  const shown = page.slice(0, limit).reverse();
  const replies =
    posts && shown.length
      ? await db
          .select()
          .from(messages)
          .where(
            inArray(
              messages.replyToId,
              shown.map((m) => m.id),
            ),
          )
          .orderBy(asc(messages.createdAt))
      : [];
  const ids = [...shown, ...replies].map((m) => m.id);
  const [mentions, attached, acks, people, authors, canPost, opens] = await Promise.all([
    ids.length
      ? db
          .select({ messageId: messageMentions.messageId, id: users.id, name: users.name })
          .from(messageMentions)
          .innerJoin(users, eq(users.id, messageMentions.userId))
          .where(inArray(messageMentions.messageId, ids))
      : [],
    ids.length
      ? db
          .select({ messageId: messageFiles.messageId, id: files.id, name: files.name, mime: files.mime })
          .from(messageFiles)
          .innerJoin(files, eq(files.id, messageFiles.fileId))
          .where(inArray(messageFiles.messageId, ids))
      : [],
    posts && ids.length ? db.select().from(announcementAcks).where(inArray(announcementAcks.messageId, ids)) : [],
    readers(db, room),
    ids.length
      ? db
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(inArray(users.id, [...new Set([...shown, ...replies].map((m) => m.authorId))]))
      : [],
    mayPost(db, actor, room, false),
    room.customerId ? canRead(actor, room.customerId) : false,
  ]);
  const nameOf = new Map(authors.map((a) => [a.id, a.name]));
  const poster = posts && can(actor, "announcement.post");
  const view = (m: (typeof shown)[number]) => {
    const seen = acks.filter((a) => a.messageId === m.id).map((a) => a.userId);
    const company = posts && !m.replyToId;
    const wrote = nameOf.get(m.authorId) ?? "";
    const rights = rightsOver(actor, room, m, canPost || m.replyToId !== null);
    return {
      id: m.id,
      at: m.createdAt,
      body: m.body,
      mine: m.authorId === actor.id && !company,
      /** An announcement speaks for the company. Only those who publish them see who wrote it. */
      author: company ? COMPANY : wrote,
      wroteBy: company && poster ? wrote : null,
      mentions: mentions.filter((x) => x.messageId === m.id).map(({ id, name }) => ({ id, name })),
      files: attached.filter((f) => f.messageId === m.id).map(({ id, name, mime }) => ({ id, name, mime })),
      edited: m.editedAt !== null,
      removed: m.removedAt && (m.removedBy === m.authorId ? ("author" as const) : ("management" as const)),
      canEdit: rights.edit,
      canRemove: rights.remove,
      acked: m.authorId === actor.id || seen.includes(actor.id),
      seen: company && poster ? seen.length : null,
      /** who has not pressed "اطّلعت" yet, for those who publish */
      waitingFor:
        company && poster ? people.filter((p) => p.id !== m.authorId && !seen.includes(p.id)).map((p) => p.name) : [],
    };
  };
  return {
    id: room.id,
    kind: room.kind,
    title: titleOf({ kind: room.kind, name: room.name, customer: found.customer, other: partner?.name ?? null }),
    presence: partner?.presence ?? null,
    customerId: room.customerId,
    /** A previous owner keeps the talk, not the file. */
    opens,
    canPost,
    /** Why there is nothing to write in */
    silent:
      canPost || posts
        ? null
        : room.kind === "direct"
          ? ("switched_off" as const)
          : found.member
            ? ("handed_over" as const)
            : ("not_member" as const),
    people: people.filter((p) => p.id !== actor.id),
    older,
    messages: shown.map((m) => ({ ...view(m), replies: replies.filter((r) => r.replyToId === m.id).map(view) })),
  };
}
export type Conversation = NonNullable<Awaited<ReturnType<typeof conversation>>>;
export type Message = Conversation["messages"][number];

export type NewMessage = { roomId: string; body: string; mentions: string[]; replyToId: string | null };
export async function sendMessage(actor: Actor, input: NewMessage, upload?: Upload) {
  const { roomId, replyToId } = input;
  const found = await findRoom(actor, roomId);
  if (!found) throw new DomainError("المحادثة دي مش موجودة.");
  const body = input.body.trim();
  if (!body && !upload) throw new DomainError("اكتب الرسالة.");
  const { room } = found;

  const write = (fresh?: Parameters<Parameters<typeof keeping>[1]>[0]) =>
    db.transaction(async (tx) => {
      if (!(await mayPost(tx, actor, room, replyToId !== null))) {
        throw new DomainError(
          room.kind === "announcements"
            ? "الإعلانات من الإدارة بس."
            : room.kind === "direct"
              ? "حساب زميلك متوقف، فمش هيقدر يقرا الرسالة."
              : "تقدر تقرا هنا، بس الكتابة للمسؤولين الحاليين.",
        );
      }
      const [target] = replyToId ? await tx.select().from(messages).where(eq(messages.id, replyToId)) : [];
      if (
        replyToId &&
        (room.kind !== "announcements" || target?.roomId !== roomId || target.replyToId || target.removedAt)
      ) {
        throw new DomainError("الإعلان ده مش موجود.");
      }
      const [message] = await tx.insert(messages).values({ roomId, authorId: actor.id, replyToId, body }).returning();
      if (!message) throw new Error("Insert returned nothing.");
      if (fresh) {
        // In a customer's room the file joins the customer's own files, and their story.
        const { customerId } = room;
        const [file] = await tx
          .insert(files)
          .values({ ...(await fresh()), customerId, uploadedBy: actor.id })
          .returning();
        if (!file) throw new Error("Insert returned nothing.");
        await tx.insert(messageFiles).values({ messageId: message.id, fileId: file.id });
        if (customerId) {
          await recordEvent(tx, { type: "file.added", actorId: actor.id, customerId, data: { name: file.name } });
        }
      }
      const data = { by: actor.name, roomId, messageId: message.id, text: excerpt(body) };
      const reach = input.mentions.length ? new Set((await readers(tx, room)).map((p) => p.id)) : new Set<string>();
      const mentioned = [...new Set(input.mentions)].filter((id) => reach.has(id));
      if (mentioned.length) {
        await tx.insert(messageMentions).values(mentioned.map((userId) => ({ messageId: message.id, userId })));
        await notify(tx, actor, mentioned, { type: "chat.mention", customerId: room.customerId, data });
      }
      if (target && !mentioned.includes(target.authorId)) {
        await notify(tx, actor, [target.authorId], { type: "chat.reply", customerId: null, data });
      }
      await seen(tx, actor, roomId);
      await announce(tx, { k: "room", id: roomId });
      if (room.kind === "announcements" && !replyToId) await queueForAll(tx, actor, `announcement:${message.id}`);
      if (room.kind === "direct") {
        const both = await tx.select().from(roomMembers).where(eq(roomMembers.roomId, roomId));
        const others = both.filter((m) => m.userId !== actor.id && !mentioned.includes(m.userId));
        await queuePushes(
          tx,
          others.map((m) => ({ userId: m.userId, itemKey: `message:${message.id}` })),
        );
      }
    });
  await (upload ? keeping(upload, write) : write());
}

/** BR-15: whoever reads without being a member leaves no trace. Only a substitute's own reading is remembered, for them. */
async function seen(conn: Tx | typeof db, actor: Actor, roomId: string) {
  await conn
    .update(roomMembers)
    .set({ lastReadAt: sql`now()` })
    .where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, actor.id)));
  if (!actor.covers?.length) return;
  const theirs = await conn.$count(
    roomMembers,
    and(eq(roomMembers.roomId, roomId), inArray(roomMembers.userId, actor.covers), eq(roomMembers.readOnly, false)),
  );
  if (!theirs) return;
  await conn
    .insert(standInReads)
    .values({ roomId, userId: actor.id, lastReadAt: sql`now()` })
    .onConflictDoUpdate({ target: [standInReads.roomId, standInReads.userId], set: { lastReadAt: sql`now()` } });
}

/** Which of these messages of private conversations this person has not seen yet, for their phone */
export const unreadDirect = async (actor: Actor, ids: string[]) =>
  (
    await db
      .select({ by: users.name, body: messages.body, roomId: messages.roomId })
      .from(messages)
      .innerJoin(rooms, and(eq(rooms.id, messages.roomId), eq(rooms.kind, "direct")))
      .innerJoin(roomMembers, and(eq(roomMembers.roomId, rooms.id), eq(roomMembers.userId, actor.id)))
      .innerJoin(users, eq(users.id, messages.authorId))
      .where(
        and(
          inArray(messages.id, ids),
          ne(messages.authorId, actor.id),
          isNull(messages.removedAt),
          or(isNull(roomMembers.lastReadAt), gt(messages.createdAt, roomMembers.lastReadAt)),
        ),
      )
      .orderBy(asc(messages.createdAt))
  ).map(({ body, ...rest }) => ({ ...rest, text: excerpt(body) }));

/** Opening a conversation also settles what the bell said about it. */
export async function readRoom(actor: Actor, roomId: string) {
  await seen(db, actor, roomId);
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.userId, actor.id),
        isNull(notifications.readAt),
        inArray(notifications.type, ["chat.mention", "chat.reply", "chat.added"]),
        sql`${notifications.data} ->> 'roomId' = ${roomId}`,
      ),
    );
}

/** Whom somebody may start talking to */
export const colleagues = (actor: Actor): Promise<Colleague[]> =>
  db
    .select({ id: users.id, name: users.name, presence: users.presence, department: departments.name })
    .from(users)
    .leftJoin(departments, eq(departments.id, users.departmentId))
    .where(and(eq(users.status, "active"), ne(users.id, actor.id)))
    .orderBy(asc(users.name));
export type Colleague = { id: string; name: string; presence: Presence; department: string | null };

/** The private room of two people. There is one, whoever opens it first. */
export async function openDirect(actor: Actor, userId: string): Promise<string> {
  if (userId === actor.id) throw new DomainError("اختار زميل.");
  const directKey = [actor.id, userId].sort().join(":");
  return db.transaction(async (tx) => {
    const [person] = await tx.select().from(users).where(eq(users.id, userId));
    if (person?.status !== "active") throw new DomainError("الموظف ده مش مفعّل.");
    const [opened] = await tx
      .insert(rooms)
      .values({ kind: "direct", directKey, createdBy: actor.id })
      .onConflictDoNothing({ target: rooms.directKey })
      .returning();
    if (opened) {
      await tx.insert(roomMembers).values([actor.id, userId].map((id) => ({ roomId: opened.id, userId: id })));
      return opened.id;
    }
    const [known] = await tx.select().from(rooms).where(eq(rooms.directKey, directKey));
    if (!known) throw new Error("The private room is gone.");
    return known.id;
  });
}

/** BR-16. With an id it changes the name and the members of a group. */
export async function saveGroup(actor: Actor, input: { id?: string; name: string; userIds: string[] }) {
  assertCan(actor, "chat.create_group");
  return db.transaction(async (tx) => {
    const wanted = [...new Set([...input.userIds, actor.id])];
    const people = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(inArray(users.id, wanted), eq(users.status, "active")));
    if (people.length !== wanted.length) throw new DomainError("فيه حد من المختارين مش مفعّل.");
    if (wanted.length < 2) throw new DomainError("اختار الأعضاء.");
    let roomId = input.id;
    if (roomId) {
      const [group] = await tx
        .update(rooms)
        .set({ name: input.name })
        .where(
          and(
            eq(rooms.id, roomId),
            eq(rooms.kind, "group"),
            // Private to its members, from the general manager too.
            inArray(
              rooms.id,
              tx.select({ id: roomMembers.roomId }).from(roomMembers).where(eq(roomMembers.userId, actor.id)),
            ),
          ),
        )
        .returning();
      if (!group) throw new DomainError("المجموعة دي مش موجودة.");
    } else {
      const [group] = await tx
        .insert(rooms)
        .values({ kind: "group", name: input.name, createdBy: actor.id })
        .returning();
      if (!group) throw new Error("Insert returned nothing.");
      roomId = group.id;
    }
    const before = (await tx.select().from(roomMembers).where(eq(roomMembers.roomId, roomId))).map((m) => m.userId);
    const gone = before.filter((id) => !wanted.includes(id));
    const added = wanted.filter((id) => !before.includes(id));
    if (gone.length) {
      await tx.delete(roomMembers).where(and(eq(roomMembers.roomId, roomId), inArray(roomMembers.userId, gone)));
      await announce(tx, { k: "needs", to: gone });
    }
    if (added.length) {
      await tx
        .insert(roomMembers)
        .values(added.map((userId) => ({ roomId: roomId as string, userId, lastReadAt: new Date() })));
      const data = { by: actor.name, roomId, name: input.name };
      await notify(tx, actor, added, { type: "chat.added", customerId: null, data });
    }
    await announce(tx, { k: "room", id: roomId });
    return roomId;
  });
}

/** The side panel: who is in it, what was shared, and for a customer's room where the customer stands. */
export async function roomDetails(actor: Actor, roomId: string) {
  const found = await findRoom(actor, roomId);
  if (!found) return null;
  const { room } = found;
  const [members, shared, slots, file] = await Promise.all([
    room.kind === "announcements"
      ? active(db).then((all) => all.map((p) => ({ ...p, readOnly: false })))
      : membersOf(db, roomId),
    db
      .select({ id: files.id, name: files.name, at: messages.createdAt, by: users.name })
      .from(messageFiles)
      .innerJoin(messages, eq(messages.id, messageFiles.messageId))
      .innerJoin(files, eq(files.id, messageFiles.fileId))
      .innerJoin(users, eq(users.id, messages.authorId))
      .where(eq(messages.roomId, roomId))
      .orderBy(desc(messages.createdAt))
      .limit(20),
    room.customerId ? db.select().from(customerOwners).where(eq(customerOwners.customerId, room.customerId)) : [],
    // A previous owner keeps the talk, not the file.
    room.customerId ? customerFile(actor, room.customerId) : null,
  ]);
  const work = file ? await tasksOf(file.id) : null;
  return {
    canEdit: room.kind === "group" && can(actor, "chat.create_group"),
    members: members.map((m) => ({
      ...m,
      roles: slots.filter((s) => s.userId === m.id).map((s) => SLOT[s.slot]),
    })),
    files: shared,
    customer: file && {
      id: file.id,
      stage: file.stage,
      nextStep: file.nextStep,
      daysLeft: file.term?.endsOn ? daysBetween(cairoDay(), file.term.endsOn) : null,
      urgency: file.urgency,
      tasks: (work?.open ?? []).slice(0, 5).map(({ id, title, dueOn }) => ({ id, title, dueOn })),
      openTasks: file.tasks.open,
    },
  };
}
export type RoomDetails = NonNullable<Awaited<ReturnType<typeof roomDetails>>>;

/** Finds conversations by name, and what was said or sent in them. */
export async function searchChat(actor: Actor, text: string) {
  const needle = normalizeArabic(text);
  if (needle.length < 2) return { rooms: [], messages: [], files: [] };
  const like = `%${needle.replace(/[\\%_]/g, "\\$&")}%`;
  const scope = await roomScope(actor);
  const partner = withOther(actor);
  const where = {
    roomId: rooms.id,
    kind: rooms.kind,
    name: rooms.name,
    customer: customers.name,
    other: partner.name,
  };
  const [named, said, sent] = await Promise.all([
    roomsOf(
      actor,
      or(
        sql`${customers.nameSearch} like ${like}`,
        sql`ar_normalize(${rooms.name}) like ${like}`,
        and(
          eq(rooms.kind, "direct"),
          sql`exists (select 1 from ${roomMembers} m join ${users} u on u.id = m.user_id
            where m.room_id = ${rooms.id} and u.id <> ${actor.id} and ar_normalize(u.name) like ${like})`,
        ),
      ),
    ),
    db
      .select({ ...where, id: messages.id, body: messages.body, at: messages.createdAt, replyTo: messages.replyToId })
      .from(messages)
      .innerJoin(rooms, eq(rooms.id, messages.roomId))
      .leftJoin(customers, eq(customers.id, rooms.customerId))
      .leftJoinLateral(partner, sql`true`)
      .where(and(scope, sql`${messages.bodySearch} like ${like}`))
      .orderBy(desc(messages.createdAt))
      .limit(20),
    db
      .select({ ...where, id: files.id, body: files.name, at: messages.createdAt, replyTo: messages.replyToId })
      .from(messageFiles)
      .innerJoin(messages, eq(messages.id, messageFiles.messageId))
      .innerJoin(files, eq(files.id, messageFiles.fileId))
      .innerJoin(rooms, eq(rooms.id, messages.roomId))
      .leftJoin(customers, eq(customers.id, rooms.customerId))
      .leftJoinLateral(partner, sql`true`)
      .where(and(scope, sql`ar_normalize(${files.name}) like ${like}`))
      .orderBy(desc(messages.createdAt))
      .limit(10),
  ]);
  const hit = ({ kind, name, customer, other, replyTo, ...h }: (typeof said)[number]) => ({
    ...h,
    title: titleOf({ kind, name, customer, other }),
    /** the message to scroll to: a reply sits under its announcement */
    under: replyTo ?? h.id,
  });
  return { rooms: named.slice(0, 20), messages: said.map(hit), files: sent.map(hit) };
}
export type ChatHits = Awaited<ReturnType<typeof searchChat>>;

/** Messages somebody was named in, the latest first */
export async function mentionsOf(actor: Actor) {
  const partner = withOther(actor);
  const found = await db
    .select({
      id: messages.id,
      roomId: rooms.id,
      kind: rooms.kind,
      name: rooms.name,
      customer: customers.name,
      other: partner.name,
      body: messages.body,
      by: users.name,
      at: messages.createdAt,
      replyTo: messages.replyToId,
    })
    .from(messageMentions)
    .innerJoin(messages, eq(messages.id, messageMentions.messageId))
    .innerJoin(users, eq(users.id, messages.authorId))
    .innerJoin(rooms, eq(rooms.id, messages.roomId))
    .leftJoin(customers, eq(customers.id, rooms.customerId))
    .leftJoinLateral(partner, sql`true`)
    .where(
      and(
        eq(messageMentions.userId, actor.id),
        await roomScope(actor),
        gt(messages.createdAt, sql`now() - interval '90 days'`),
      ),
    )
    .orderBy(desc(messages.createdAt))
    .limit(30);
  return found.map(({ kind, name, customer, other, replyTo, ...m }) => ({
    ...m,
    title: titleOf({ kind, name, customer, other }),
    under: replyTo ?? m.id,
  }));
}
