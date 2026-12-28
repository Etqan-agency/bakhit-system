import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { mentionedIn, mentionQuery, splitMentions } from "@/lib/chat";
import { addDays, cairoDay, morningOf } from "@/lib/dates";
import type { Slot } from "@/lib/labels";
import { type Need, remindDay, ringing } from "@/lib/needs";
import type { Actor } from "@/lib/policy";
import { db, pool } from "@/server/db";
import {
  customerOwners,
  customers,
  deals,
  events,
  files,
  leaves,
  messages,
  notifications,
  reminders,
  roomMembers,
  rooms,
  snoozes,
  users,
} from "@/server/db/schema";
import {
  conversation,
  mentionsOf,
  openDirect,
  readersOf,
  readRoom,
  roomDetails,
  roomsOf,
  saveGroup,
  searchChat,
  sendMessage,
  unreadRooms,
} from "@/server/domain/chat";
import { logUpdate } from "@/server/domain/customer-file";
import { assignCustomers, remindQuietDeals } from "@/server/domain/customers";
import { findFile } from "@/server/domain/files";
import {
  acknowledge,
  addNote,
  addReminder,
  answerNote,
  finishReminder,
  needsYou,
  promised,
  snooze,
  wakeNeeds,
} from "@/server/domain/needs";
import { readAllNotices } from "@/server/domain/notices";
import { actorOf, setPresence } from "@/server/domain/people";
import { subscribe } from "@/server/live";
import { actorFor } from "./actor";

let gm: Actor;
let accounts: Actor;
let boss: Actor;
let operator: Actor;
let seller: Actor;
let seller2: Actor;
let viewer: Actor;
let salesManager: Actor;
beforeAll(async () => {
  [gm, accounts, boss, operator, seller, seller2, viewer, salesManager] = (await Promise.all(
    ["gm", "accounts", "relationship.manager", "operations", "sales", "sales2", "viewer", "sales.manager"].map(
      actorFor,
    ),
  )) as [Actor, Actor, Actor, Actor, Actor, Actor, Actor, Actor];
});
afterAll(() => pool.end());

let n = 0;
async function add(owners: Partial<Record<Slot, Actor>>, stage: "sales" | "operations" = "operations") {
  const [customer] = await db
    .insert(customers)
    .values({ name: `عميل كلام اختبار ${++n}`, stage })
    .returning();
  const customerId = customer?.id as string;
  if (stage === "sales") await db.insert(deals).values({ customerId });
  const rows = Object.entries(owners).map(([slot, a]) => ({ customerId, slot: slot as Slot, userId: a.id }));
  if (rows.length) await db.insert(customerOwners).values(rows);
  const [room] = await db.select().from(rooms).where(eq(rooms.customerId, customerId));
  return { customerId, roomId: room?.id as string };
}
const say = (actor: Actor, roomId: string, body: string, mentions: string[] = [], replyToId: string | null = null) =>
  sendMessage(actor, { roomId, body, mentions, replyToId });
const open = (actor: Actor, roomId: string) => conversation(actor, roomId, { take: 40 });
const inList = async (actor: Actor, roomId: string) => (await roomsOf(actor)).find((r) => r.id === roomId);
const about = async (actor: Actor, customerId: string) =>
  (await needsYou(actor)).filter((x) => x.customer?.id === customerId);

describe("the room of a customer", () => {
  test("exists from the first moment, with whoever is responsible in it", async () => {
    const { roomId } = await add({ operations: operator, account_manager: accounts });
    const members = await db.select().from(roomMembers).where(eq(roomMembers.roomId, roomId));
    expect(members.map((m) => m.userId).sort()).toEqual([operator.id, accounts.id].sort());
    expect(members.every((m) => !m.readOnly)).toBe(true);
  });
  test("BR-15: after a handover the previous owner reads and does not write, and may come back", async () => {
    const { customerId, roomId } = await add({ sales: seller }, "sales");
    await say(seller, roomId, "أول كلام");
    await assignCustomers(salesManager, { customerIds: [customerId], userId: seller2.id, slot: "sales" });
    const taken = await open(seller2, roomId);
    expect(taken?.messages.map((m) => m.body)).toEqual(["أول كلام"]);
    // The name leads to the file only for whoever may open it.
    expect(taken).toMatchObject({ customerId, opens: true });
    expect(await inList(seller2, roomId)).toMatchObject({ unread: 0 });
    await say(seller2, roomId, "معاكم");
    const before = await open(seller, roomId);
    expect(before).toMatchObject({ canPost: false, silent: "handed_over", customerId, opens: false });
    expect(before?.messages).toHaveLength(2);
    expect(await inList(seller, roomId)).toMatchObject({ unread: 0 });
    await expect(say(seller, roomId, "لسه هنا")).rejects.toThrow("الحاليين");
    expect((await roomDetails(seller, roomId))?.customer).toBeNull();
    await assignCustomers(salesManager, { customerIds: [customerId], userId: seller.id, slot: "sales" });
    expect(await open(seller, roomId)).toMatchObject({ canPost: true });
  });
  test("someone with two roles stays a full member when one of them moves on", async () => {
    const { customerId, roomId } = await add({ account_manager: accounts, onboarding: accounts });
    await db
      .delete(customerOwners)
      .where(and(eq(customerOwners.customerId, customerId), eq(customerOwners.slot, "onboarding")));
    expect(await open(accounts, roomId)).toMatchObject({ canPost: true });
  });
  test("a manager reads without showing up, may write, and outsiders do not even find it", async () => {
    const { roomId } = await add({ operations: operator });
    await say(operator, roomId, "كلام الفريق");
    expect((await open(gm, roomId))?.messages).toHaveLength(1);
    expect(await inList(gm, roomId)).toMatchObject({ member: false, unread: 0 });
    await readRoom(gm, roomId);
    expect((await roomDetails(operator, roomId))?.members.map((m) => m.name)).toEqual([operator.name]);
    await say(gm, roomId, "كملوا");
    expect(await open(seller, roomId)).toBeNull();
    expect(await inList(seller, roomId)).toBeUndefined();
    expect(await roomDetails(seller, roomId)).toBeNull();
    await expect(say(seller, roomId, "أنا كمان")).rejects.toThrow("مش موجودة");
  });
  test("a department viewer reads and does not write", async () => {
    const { roomId } = await add({ sales: seller }, "sales");
    expect(await open(viewer, roomId)).toMatchObject({ canPost: false, silent: "not_member" });
    await expect(say(viewer, roomId, "تعليق")).rejects.toThrow();
  });
  test("counts what is new, until it is opened", async () => {
    const { roomId } = await add({ operations: operator, account_manager: accounts });
    const before = await unreadRooms(accounts);
    await say(operator, roomId, "واحد");
    await say(operator, roomId, "اتنين");
    expect(await inList(accounts, roomId)).toMatchObject({
      unread: 2,
      preview: `${operator.name.split(" ")[0]}: اتنين`,
    });
    expect(await inList(operator, roomId)).toMatchObject({ unread: 0, preview: "أنت: اتنين" });
    expect(await unreadRooms(accounts)).toBe(before + 1);
    await readRoom(accounts, roomId);
    expect(await inList(accounts, roomId)).toMatchObject({ unread: 0 });
    expect(await unreadRooms(accounts)).toBe(before);
  });
  test("a substitute has news from the rooms of the colleague on leave, and leaves the colleague's own alone", async () => {
    const { roomId } = await add({ operations: operator, account_manager: accounts });
    await say(accounts, roomId, "قبل الإجازة");
    const today = cairoDay();
    await db.update(messages).set({ createdAt: sql`now() - interval '3 days'` }).where(eq(messages.roomId, roomId));
    const [leave] = await db
      .insert(leaves)
      .values({ userId: operator.id, substituteId: seller2.id, startsOn: today, endsOn: today })
      .returning();
    const mate = (await actorOf(seller2.id)) as Actor;
    const before = await unreadRooms(mate);
    expect(await inList(mate, roomId)).toMatchObject({ member: false, unread: 0 });
    await say(accounts, roomId, "مين معايا؟");
    expect(await inList(mate, roomId)).toMatchObject({ unread: 1 });
    expect(await unreadRooms(mate)).toBe(before + 1);
    // The general manager reads the same room and is still told nothing.
    expect(await inList(gm, roomId)).toMatchObject({ unread: 0 });
    await readRoom(mate, roomId);
    expect(await inList(mate, roomId)).toMatchObject({ unread: 0 });
    expect(await unreadRooms(mate)).toBe(before);
    await say(mate, roomId, "أنا مكانها");
    // What was said in the room since they were in it, whoever read it meanwhile.
    expect(await inList(operator, roomId)).toMatchObject({ unread: 2 });
    expect((await roomDetails(accounts, roomId))?.members.map((m) => m.id)).not.toContain(mate.id);
    await db.delete(leaves).where(eq(leaves.id, leave?.id as string));
    await say(accounts, roomId, "رجعت؟");
    expect(await inList((await actorOf(seller2.id)) as Actor, roomId)).toBeUndefined();
  });
  test("a mention reaches whoever can read the room, and opening it settles it", async () => {
    const { customerId, roomId } = await add({ operations: operator, account_manager: accounts });
    await say(operator, roomId, `@${accounts.name} شوفي`, [accounts.id, seller.id, operator.id, accounts.id]);
    expect((await about(accounts, customerId)).map((x) => x.kind)).toEqual(["notice"]);
    expect(await about(seller, customerId)).toEqual([]);
    expect(await about(operator, customerId)).toEqual([]);
    expect(await inList(accounts, roomId)).toMatchObject({ mentioned: true });
    expect((await mentionsOf(accounts))[0]).toMatchObject({ roomId, by: operator.name });
    await readRoom(accounts, roomId);
    expect(await about(accounts, customerId)).toEqual([]);
    expect(await inList(accounts, roomId)).toMatchObject({ mentioned: false });
  });
  test("a file joins the customer's files, and stays open for the previous owner", async () => {
    const { customerId, roomId } = await add({ sales: seller }, "sales");
    const upload = { name: "عقد الفرع.pdf", content: new Uint8Array([1, 2, 3]) };
    await sendMessage(seller, { roomId, body: "", mentions: [], replyToId: null }, upload);
    const [file] = await db.select().from(files).where(eq(files.customerId, customerId));
    expect(file?.name).toBe("عقد الفرع.pdf");
    expect(await db.$count(events, and(eq(events.customerId, customerId), eq(events.type, "file.added")))).toBe(1);
    await assignCustomers(salesManager, { customerIds: [customerId], userId: seller2.id, slot: "sales" });
    expect(await findFile(seller, file?.id as string)).not.toBeNull();
    expect(await findFile(operator, file?.id as string)).toBeNull();
    const refused = { name: "صفحة.html", content: new Uint8Array([1]) };
    await expect(sendMessage(seller2, { roomId, body: "شوف", mentions: [], replyToId: null }, refused)).rejects.toThrow(
      "مش مدعوم",
    );
    expect((await open(seller2, roomId))?.messages).toHaveLength(1);
  });
});

describe("private talks and groups", () => {
  test("two people share one room, whoever opens it, and nobody else reads it", async () => {
    const [one, two] = await Promise.all([openDirect(seller, seller2.id), openDirect(seller2, seller.id)]);
    expect(one).toBe(two);
    await say(seller, one, "كلمة سر");
    expect(await inList(seller2, one)).toMatchObject({ title: seller.name, unread: 1 });
    expect(await open(gm, one)).toBeNull();
    expect((await searchChat(gm, "كلمة سر")).messages).toEqual([]);
    expect((await searchChat(seller2, "كلمه سر")).messages).toHaveLength(1);
    await expect(openDirect(seller, seller.id)).rejects.toThrow();
  });
  test("nobody writes to an account that was switched off, and what was said stays", async () => {
    const [left] = await db
      .insert(users)
      .values({ name: "زميل مشي", email: `left.${crypto.randomUUID()}@example.com`, status: "active" })
      .returning();
    const id = left?.id as string;
    const room = await openDirect(seller, id);
    await say(seller, room, "سلام");
    expect(await open(seller, room)).toMatchObject({ canPost: true, silent: null, presence: "available" });
    await db.update(users).set({ status: "disabled" }).where(eq(users.id, id));
    const talk = await open(seller, room);
    expect(talk).toMatchObject({ canPost: false, silent: "switched_off", presence: null, title: "زميل مشي" });
    expect(talk?.messages).toHaveLength(1);
    await expect(say(seller, room, "لسه هنا؟")).rejects.toThrow("متوقف");
    expect(await inList(seller, room)).toMatchObject({ presence: null });
  });
  test("BR-16: only the general manager opens a group and changes who is in it", async () => {
    await expect(saveGroup(boss, { name: "قسمي", userIds: [accounts.id] })).rejects.toThrow("صلاحياتك");
    const id = await saveGroup(gm, { name: "مشروع", userIds: [accounts.id, operator.id] });
    expect((await needsYou(accounts)).some((x) => x.href === `/chat/${id}`)).toBe(true);
    await say(accounts, id, "حاضر");
    await saveGroup(gm, { id, name: "المشروع الجديد", userIds: [operator.id, seller.id] });
    expect(await open(accounts, id)).toBeNull();
    expect(await open(seller, id)).toMatchObject({ title: "المشروع الجديد", canPost: true });
  });
});

describe("announcements", () => {
  const room = async () => (await roomsOf(gm)).find((r) => r.kind === "announcements")?.id as string;
  test("speak for the company, wait for everyone, and anybody may reply", async () => {
    const id = await room();
    await expect(say(seller, id, "إعلان مني")).rejects.toThrow("الإدارة بس");
    await say(gm, id, "اجتماع عام اختبار");
    const shown = async (a: Actor) => (await open(a, id))?.messages.at(-1);
    const message = await shown(seller);
    expect(message).toMatchObject({ author: "إدارة عبدالله بخيت", wroteBy: null, acked: false, seen: null });
    const waiting = async (a: Actor) => (await needsYou(a)).some((x) => x.id === message?.id);
    expect(await waiting(seller)).toBe(true);
    expect(await waiting(gm)).toBe(false);
    await acknowledge(seller, message?.id as string);
    await acknowledge(seller, message?.id as string);
    expect(await waiting(seller)).toBe(false);
    const own = await shown(gm);
    expect(own).toMatchObject({ seen: 1, wroteBy: gm.name });
    expect(own?.waitingFor).toContain(operator.name);
    expect(own?.waitingFor).not.toContain(seller.name);

    await say(seller, id, "هنكون موجودين", [], message?.id);
    expect((await shown(operator))?.replies).toMatchObject([{ body: "هنكون موجودين", author: seller.name }]);
    expect((await needsYou(gm)).some((x) => x.title.includes("هنكون موجودين"))).toBe(true);
    const reply = (await shown(gm))?.replies[0]?.id as string;
    await expect(say(seller, id, "رد على رد", [], reply)).rejects.toThrow();
  });
});

describe("search", () => {
  test("finds rooms, words with other spellings, and files, only where the person may read", async () => {
    const { roomId } = await add({ operations: operator });
    const name = `عميل كلام اختبار ${n}`;
    await say(operator, roomId, "التصوير يوم الأحد في زرقاء اليمامة");
    const content = new Uint8Array([1]);
    await sendMessage(
      operator,
      { roomId, body: "", mentions: [], replyToId: null },
      { name: "خريطة الزرقاء.png", content },
    );
    const hits = await searchChat(operator, "زرقاء");
    expect(hits.messages.map((m) => m.roomId)).toEqual([roomId]);
    expect(hits.files.map((f) => f.roomId)).toEqual([roomId]);
    expect((await searchChat(operator, "الاحد في")).messages.some((m) => m.roomId === roomId)).toBe(true);
    expect((await searchChat(operator, name)).rooms.some((r) => r.id === roomId)).toBe(true);
    expect(await searchChat(seller, "زرقاء")).toEqual({ rooms: [], messages: [], files: [] });
    expect((await searchChat(operator, "%%")).messages).toEqual([]);
  });
  test("opening an old message loads far enough back", async () => {
    const { roomId } = await add({ operations: operator });
    for (let i = 0; i < 12; i++) await say(operator, roomId, `سطر ${i}`);
    const all = await conversation(operator, roomId, { take: 40 });
    const oldest = all?.messages[0]?.id as string;
    const short = await conversation(operator, roomId, { take: 3 });
    expect(short).toMatchObject({ older: true });
    expect(short?.messages.map((m) => m.body)).toEqual(["سطر 9", "سطر 10", "سطر 11"]);
    const back = await conversation(operator, roomId, { take: 3, at: oldest });
    expect(back?.messages[0]?.id).toBe(oldest);
  });
});

describe("notes between colleagues", () => {
  test("a question needs an answer, and the answer goes back", async () => {
    const { customerId } = await add({ operations: operator, account_manager: accounts });
    await addNote(accounts, { customerId, toUserId: operator.id, kind: "question", body: "خلصت الصور؟" });
    const [note] = await about(operator, customerId);
    expect(note).toMatchObject({ note: "question", important: false });
    expect((await promised(accounts)).asked.some((x) => x.id === note?.id)).toBe(true);
    const id = note?.id as string;
    await expect(answerNote(operator, { id, reply: null })).rejects.toThrow("محتاج رد");
    await answerNote(operator, { id, reply: "أيوه، امبارح" });
    // From another tab that did not know: closing it twice says nothing, but an answer is not lost in silence.
    await answerNote(operator, { id, reply: null });
    await expect(answerNote(operator, { id, reply: "لسه" })).rejects.toThrow("اتقفلت");
    expect(await about(operator, customerId)).toEqual([]);
    expect((await about(accounts, customerId))[0]?.title).toContain("أيوه، امبارح");
  });
  test("refused: to somebody who is not responsible, to oneself, and by somebody from outside", async () => {
    const { customerId } = await add({ operations: operator });
    const body = { customerId, kind: "task" as const, body: "اعمل كده" };
    await expect(addNote(gm, { ...body, toUserId: seller.id })).rejects.toThrow("المسؤولين");
    await expect(addNote(operator, { ...body, toUserId: operator.id })).rejects.toThrow("ذكّرني");
    await expect(addNote(seller, { ...body, toUserId: operator.id })).rejects.toThrow();
  });
});

describe("reminders and later", () => {
  test("a reminder comes back on its morning, once, and only to who asked", async () => {
    const { customerId } = await add({ operations: operator, account_manager: accounts });
    await expect(addReminder(accounts, { customerId, day: cairoDay(), note: null })).rejects.toThrow("يوم جاي");
    await expect(addReminder(seller, { customerId, day: addDays(cairoDay(), 2), note: null })).rejects.toThrow();
    await addReminder(accounts, { customerId, day: addDays(cairoDay(), 2), note: "أكلمه" });
    expect(await about(accounts, customerId)).toEqual([]);
    expect((await promised(accounts)).upcoming.some((r) => r.customer.id === customerId)).toBe(true);
    // Well past: the clock of the database may run a little behind this one.
    await db
      .update(reminders)
      .set({ remindAt: new Date(Date.now() - 60_000) })
      .where(eq(reminders.customerId, customerId));
    await wakeNeeds();
    const [due] = await about(accounts, customerId);
    expect(due).toMatchObject({ kind: "reminder", title: "أكلمه", important: true });
    expect(await about(operator, customerId)).toEqual([]);
    await finishReminder(operator, due?.id as string);
    expect(await about(accounts, customerId)).toHaveLength(1);
    await finishReminder(accounts, due?.id as string);
    expect(await about(accounts, customerId)).toEqual([]);
  });
  test("what was put off is gone until its time", async () => {
    const { customerId } = await add({ operations: operator, account_manager: accounts });
    await addNote(accounts, { customerId, toUserId: operator.id, kind: "task", body: "بعدين" });
    const key = (await about(operator, customerId))[0]?.key as string;
    await expect(snooze(operator, { key, until: new Date(Date.now() - 1000) })).rejects.toThrow("وقت جاي");
    await snooze(operator, { key, until: new Date(Date.now() + 3_600_000) });
    expect(await about(operator, customerId)).toEqual([]);
    await snooze(operator, { key, until: new Date(Date.now() + 60) });
    await new Promise((r) => setTimeout(r, 500));
    await wakeNeeds();
    expect(await about(operator, customerId)).toHaveLength(1);
  });
  test("quiet deals are counted once a day", async () => {
    const { customerId } = await add({ sales: seller2 }, "sales");
    const old = new Date(Date.now() - 30 * 86_400_000);
    await db.update(deals).set({ column: "follow_up", lastContactAt: old }).where(eq(deals.customerId, customerId));
    await remindQuietDeals();
    await remindQuietDeals();
    const quiet = and(eq(notifications.userId, seller2.id), eq(notifications.type, "deals.quiet"));
    expect(await db.$count(notifications, quiet)).toBe(1);
    await remindQuietDeals(addDays(cairoDay(), 1));
    const rows = await db.select().from(notifications).where(quiet);
    expect(rows.filter((r) => !r.readAt)).toHaveLength(1);
    await readAllNotices(seller2);
    expect((await needsYou(seller2)).some((x) => x.kind === "notice")).toBe(false);
  });
  test("what was put off comes back, also after everything else was marked as read", async () => {
    const { customerId } = await add({}, "sales");
    await assignCustomers(salesManager, { customerIds: [customerId], userId: seller2.id, slot: "sales" });
    const [one] = (await needsYou(seller2)).filter((x) => x.customer?.id === customerId);
    await snooze(seller2, { key: one?.key as string, until: new Date(Date.now() + 3_600_000) });
    await readAllNotices(seller2);
    await db
      .update(snoozes)
      .set({ until: new Date(Date.now() - 1_000) })
      .where(eq(snoozes.userId, seller2.id));
    expect((await needsYou(seller2)).map((x) => x.key)).toContain(one?.key);
  });
  test("handing over several customers at once is one line in the bell", async () => {
    const [a, b] = [await add({}, "sales"), await add({}, "sales")];
    const before = (await needsYou(seller)).length;
    await assignCustomers(salesManager, {
      customerIds: [a.customerId, b.customerId],
      userId: seller.id,
      slot: "sales",
    });
    const needs = await needsYou(seller);
    expect(needs).toHaveLength(before + 1);
    expect(needs.some((x) => x.title === `${salesManager.name} سلّمك عميلين` && x.href === "/customers")).toBe(true);
  });
});

describe("live hints", () => {
  test("reach only those who may read the room, and nothing is sent when the change is rolled back", async () => {
    const { roomId } = await add({ operations: operator, account_manager: accounts });
    const heard: string[] = [];
    const stops = [accounts, seller, gm, operator].map((actor) =>
      subscribe({ actor, tell: (kind) => heard.push(`${actor.name}:${kind}`) }, readersOf),
    );
    await new Promise((r) => setTimeout(r, 400));
    heard.length = 0;
    await say(operator, roomId, "حد هنا؟");
    await expect
      .poll(() => heard.filter((h) => h.endsWith(":room")).sort())
      .toEqual([accounts, gm, operator].map((a) => `${a.name}:room`).sort());
    heard.length = 0;
    await expect(say(operator, roomId, "  ")).rejects.toThrow();
    await setPresence(gm, "dnd");
    await expect.poll(() => heard.length).toBe(4);
    expect(heard.every((h) => h.endsWith(":change"))).toBe(true);
    await db
      .update(users)
      .set({ presence: "available" })
      .where(inArray(users.id, [gm.id]));
    for (const stop of stops) stop();
  });

  test("an update on a customer and a seen announcement reach the open pages", async () => {
    const { customerId } = await add({ sales: seller }, "sales");
    await logUpdate(seller, { customerId, type: "call", body: "أول مكالمة" });
    const news = (await roomsOf(gm)).find((r) => r.kind === "announcements")?.id as string;
    await say(gm, news, "إعلان يتعدّ مين شافه");
    const announcement = (await conversation(gm, news, { take: 1 }))?.messages[0]?.id as string;
    const heard: string[] = [];
    const stop = subscribe({ actor: gm, tell: (kind) => heard.push(kind) }, readersOf);
    await new Promise((r) => setTimeout(r, 400));
    heard.length = 0;
    await logUpdate(seller, { customerId, type: "call", body: "تاني مكالمة" });
    await expect.poll(() => heard).toEqual(["change"]);
    await acknowledge(accounts, announcement);
    await acknowledge(accounts, announcement);
    await new Promise((r) => setTimeout(r, 200));
    expect(heard).toEqual(["change", "needs"]);
    stop();
  });
  test("a page that loaded before the latest change hears about it as soon as it listens", async () => {
    const before = Date.now();
    const first = subscribe({ actor: gm, tell: () => {} }, readersOf);
    await setPresence(gm, "available");
    await new Promise((r) => setTimeout(r, 150));
    const heard: string[] = [];
    const stops = [before, Date.now()].map((since) =>
      subscribe({ actor: seller, tell: () => heard.push(String(since)) }, readersOf, since),
    );
    expect(heard).toEqual([String(before)]);
    for (const stop of [first, ...stops]) stop();
  });
  test("a dropped connection comes back, and everyone loads again", async () => {
    const heard: string[] = [];
    const stop = subscribe({ actor: seller, tell: (kind) => heard.push(kind) }, readersOf);
    await db.execute(
      sql`select pg_terminate_backend(pid) from pg_stat_activity
        where datname = current_database() and pid <> pg_backend_pid() and query like 'listen %'`,
    );
    await expect.poll(() => heard.length, { timeout: 6_000 }).toBeGreaterThan(0);
    heard.length = 0;
    await setPresence(gm, "available");
    await expect.poll(() => heard).toEqual(["change"]);
    stop();
  }, 12_000);
});

describe("the small rules", () => {
  const people = [
    { id: "1", name: "محمد علي" },
    { id: "2", name: "محمد علي حسن" },
  ];
  test("a mention takes the longest name", () => {
    expect(splitMentions("يا @محمد علي حسن و@محمد علي، ردوا @حد", people)).toEqual([
      "يا ",
      people[1],
      " و",
      people[0],
      "، ردوا @",
      "حد",
    ]);
    expect(mentionedIn("@محمد علي @محمد علي", people)).toEqual(["1"]);
  });
  test("an @ asks for names while a name is being written", () => {
    expect(mentionQuery("يا @مح", 6)).toBe("مح");
    expect(mentionQuery("يا @", 4)).toBe("");
    expect(mentionQuery("@محمد عل", 8)).toBe("محمد عل");
    expect(mentionQuery("a@b.com", 7)).toBeNull();
    expect(mentionQuery("@محمد علي تمام كده", 18)).toBeNull();
  });
  test("reminder days: Sunday is always the coming one", () => {
    expect(remindDay("tomorrow", "2026-12-31")).toBe("2027-01-01");
    expect(remindDay("three", "2026-12-22")).toBe("2026-12-25");
    expect(remindDay("sunday", "2026-12-22")).toBe("2026-12-27");
    expect(remindDay("sunday", "2026-12-27")).toBe("2027-01-03");
    expect(remindDay("week", "2026-12-22")).toBe("2026-12-29");
  });
  test("nine in the morning, in winter and in summer time", () => {
    expect(morningOf("2026-12-22").toISOString()).toBe("2026-12-22T07:00:00.000Z");
    expect(morningOf("2026-07-01").toISOString()).toBe("2026-07-01T06:00:00.000Z");
  });
  test("do not disturb lets only the important through", () => {
    const needs = [{ important: true }, { important: false }] as Need[];
    expect(ringing(needs, "available")).toHaveLength(2);
    expect(ringing(needs, "busy")).toHaveLength(2);
    expect(ringing(needs, "dnd")).toHaveLength(1);
  });
});
