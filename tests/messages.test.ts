import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { stillChangeable } from "@/lib/chat";
import type { Slot } from "@/lib/labels";
import type { Actor } from "@/lib/policy";
import { db, pool } from "@/server/db";
import { customerOwners, customers, deals, events, files, messages, notifications, rooms } from "@/server/db/schema";
import {
  conversation,
  mentionsOf,
  openDirect,
  roomDetails,
  roomsOf,
  saveGroup,
  searchChat,
  sendMessage,
  unreadRooms,
} from "@/server/domain/chat";
import { assignCustomers } from "@/server/domain/customers";
import { findFile } from "@/server/domain/files";
import { editMessage, removeMessage } from "@/server/domain/messages";
import { acknowledge, needsYou } from "@/server/domain/needs";
import { read } from "@/server/storage";
import { actorFor } from "./actor";

let gm: Actor;
let accounts: Actor;
let boss: Actor;
let operator: Actor;
let seller: Actor;
let seller2: Actor;
let salesManager: Actor;
beforeAll(async () => {
  [gm, accounts, boss, operator, seller, seller2, salesManager] = (await Promise.all(
    ["gm", "accounts", "operations.manager", "operations", "sales", "sales2", "sales.manager"].map(actorFor),
  )) as [Actor, Actor, Actor, Actor, Actor, Actor, Actor];
});
afterAll(() => pool.end());

let n = 0;
async function add(owners: Partial<Record<Slot, Actor>>, stage: "sales" | "operations" = "operations") {
  const [customer] = await db
    .insert(customers)
    .values({ name: `عميل رسايل اختبار ${++n}`, stage })
    .returning();
  const customerId = customer?.id as string;
  if (stage === "sales") await db.insert(deals).values({ customerId });
  const rows = Object.entries(owners).map(([slot, a]) => ({ customerId, slot: slot as Slot, userId: a.id }));
  await db.insert(customerOwners).values(rows);
  const [room] = await db.select().from(rooms).where(eq(rooms.customerId, customerId));
  return { customerId, roomId: room?.id as string };
}
type Sent = { mentions?: string[]; replyToId?: string; file?: string };
/** Sends it and says which message it became */
async function say(actor: Actor, roomId: string, body: string, { mentions = [], replyToId, file }: Sent = {}) {
  const upload = file ? { name: file, content: new Uint8Array([1, 2, 3]) } : undefined;
  await sendMessage(actor, { roomId, body, mentions, replyToId: replyToId ?? null }, upload);
  const talk = await conversation(actor, roomId, { take: 40 });
  const all = talk?.messages.flatMap((m) => [m, ...m.replies]) ?? [];
  const sent = replyToId ? talk?.messages.find((m) => m.id === replyToId)?.replies.at(-1) : talk?.messages.at(-1);
  expect(all.map((m) => m.id)).toContain(sent?.id);
  return sent?.id as string;
}
const seen = async (actor: Actor, roomId: string, id: string) =>
  (await conversation(actor, roomId, { take: 40 }))?.messages
    .flatMap((m) => [m, ...m.replies])
    .find((m) => m.id === id);
const change = (actor: Actor, id: string, body: string, mentions: string[] = [], again = false) =>
  editMessage(actor, { id, body, mentions, again });
const age = (id: string, hours: number) =>
  db
    .update(messages)
    .set({ createdAt: sql`now() - ${hours} * interval '1 hour'` })
    .where(eq(messages.id, id));
const rung = async (actor: Actor, id: string) =>
  (await db.select().from(notifications).where(eq(notifications.userId, actor.id)))
    .filter((x) => x.data.messageId === id)
    .map((x) => `${x.type}: ${x.data.text}`);

test("a message can be changed for a day", () => {
  const at = new Date("2026-12-23T10:00:00Z");
  expect(stillChangeable(at, new Date("2026-12-24T09:59:00Z"))).toBe(true);
  expect(stillChangeable(at, new Date("2026-12-24T10:00:00Z"))).toBe(false);
});

describe("BR-26: changing what was written", () => {
  test("only by whoever wrote it, and everyone sees that it changed", async () => {
    const { roomId } = await add({ operations: operator, account_manager: accounts });
    const id = await say(operator, roomId, "الميعاد الحد");
    expect(await seen(operator, roomId, id)).toMatchObject({ canEdit: true, canRemove: true, edited: false });
    expect(await seen(accounts, roomId, id)).toMatchObject({ canEdit: false, canRemove: false });
    for (const other of [accounts, boss, gm]) await expect(change(other, id, "غيره")).rejects.toThrow("إنت كتبتها");
    await expect(change(seller, id, "غيره")).rejects.toThrow("مش موجودة");
    await change(operator, id, "  الميعاد الاتنين ");
    expect(await seen(accounts, roomId, id)).toMatchObject({ body: "الميعاد الاتنين", edited: true });
    expect((await searchChat(operator, "الميعاد الاتنين")).messages.some((m) => m.id === id)).toBe(true);
    await expect(change(operator, id, "  ")).rejects.toThrow("فاضية");
  });
  test("saving it as it was changes nothing", async () => {
    const { roomId } = await add({ operations: operator });
    const id = await say(operator, roomId, "زي ما هي");
    await change(operator, id, "زي ما هي");
    expect(await seen(operator, roomId, id)).toMatchObject({ edited: false });
  });
  test("not after a day, and not where they no longer write", async () => {
    const { roomId } = await add({ operations: operator });
    const old = await say(operator, roomId, "قديمة");
    await age(old, 25);
    expect(await seen(operator, roomId, old)).toMatchObject({ canEdit: false, canRemove: false });
    await expect(change(operator, old, "جديدة")).rejects.toThrow("عدّى يوم");
    await expect(removeMessage(operator, old)).rejects.toThrow("عدّى يوم");

    const lead = await add({ sales: seller }, "sales");
    const said = await say(seller, lead.roomId, "وعدته بخصم");
    await assignCustomers(salesManager, { customerIds: [lead.customerId], userId: seller2.id, slot: "sales" });
    expect(await seen(seller, lead.roomId, said)).toMatchObject({ canEdit: false, canRemove: false });
    await expect(change(seller, said, "ما وعدتوش")).rejects.toThrow();
    await expect(removeMessage(seller, said)).rejects.toThrow();
  });
  test("the bell follows: who was called, who is called now, and the words", async () => {
    const { roomId } = await add({ operations: operator, account_manager: accounts });
    const id = await say(operator, roomId, `@${accounts.name} الصور`, { mentions: [accounts.id] });
    await change(operator, id, `@${accounts.name} الصور والعنوان`, [accounts.id]);
    expect(await rung(accounts, id)).toEqual([`chat.mention: @${accounts.name} الصور والعنوان`]);

    // The seller cannot read this room, so naming them reaches nobody.
    await change(operator, id, `@${boss.name} الصور`, [boss.id, seller.id]);
    expect(await rung(accounts, id)).toEqual([]);
    expect((await mentionsOf(accounts)).some((m) => m.id === id)).toBe(false);
    expect(await rung(boss, id)).toEqual([`chat.mention: @${boss.name} الصور`]);
    expect((await mentionsOf(boss)).some((m) => m.id === id)).toBe(true);
    expect(await rung(seller, id)).toEqual([]);
  });
  test("a message with a file may lose its words", async () => {
    const { roomId } = await add({ operations: operator });
    const id = await say(operator, roomId, "الواجهة", { file: "واجهة.png" });
    await change(operator, id, "");
    expect(await seen(operator, roomId, id)).toMatchObject({ body: "", edited: true, files: [{ name: "واجهة.png" }] });
  });
});

describe("BR-27: taking it out", () => {
  test("the words, the calls and the search are gone, the place stays", async () => {
    const { roomId } = await add({ operations: operator, account_manager: accounts });
    const before = await unreadRooms(accounts);
    const id = await say(operator, roomId, `@${accounts.name} كلمة السر بطيخ`, { mentions: [accounts.id] });
    expect(await unreadRooms(accounts)).toBe(before + 1);
    await removeMessage(operator, id);
    await removeMessage(operator, id);
    expect(await unreadRooms(accounts)).toBe(before);
    expect(await seen(accounts, roomId, id)).toMatchObject({ body: "", mentions: [], removed: "author", files: [] });
    expect(await rung(accounts, id)).toEqual([]);
    expect((await searchChat(accounts, "بطيخ")).messages).toEqual([]);
    const [row] = await db.select().from(messages).where(eq(messages.id, id));
    expect(row).toMatchObject({ body: "", bodySearch: "", removedBy: operator.id });
    const inList = (await roomsOf(accounts)).find((r) => r.id === roomId);
    expect(inList).toMatchObject({ unread: 0, mentioned: false });
    expect(inList?.preview).toContain("رسالة اتمسحت");
    await expect(change(operator, id, "رجعت")).rejects.toThrow("اتمسحت");
  });
  test("its file leaves the customer and the disk, and the story says so", async () => {
    const { customerId, roomId } = await add({ operations: operator });
    const id = await say(operator, roomId, "", { file: "عقد عميل تاني.pdf" });
    const [file] = await db.select().from(files).where(eq(files.customerId, customerId));
    const other = await say(operator, roomId, "", { file: "الصح.pdf" });
    await removeMessage(operator, id);
    expect(await findFile(operator, file?.id as string)).toBeNull();
    expect((await roomDetails(operator, roomId))?.files.map((f) => f.name)).toEqual(["الصح.pdf"]);
    expect(await seen(operator, roomId, other)).toMatchObject({ files: [{ name: "الصح.pdf" }] });
    await expect(new Response(read(file?.storageKey as string)).bytes()).rejects.toThrow("ENOENT");
    const story = await db
      .select()
      .from(events)
      .where(and(eq(events.customerId, customerId), eq(events.type, "file.removed")));
    expect(story).toMatchObject([{ actorId: operator.id, data: { name: "عقد عميل تاني.pdf" } }]);
  });
  test("the general manager takes out anybody's, at any time, but not in a private talk", async () => {
    const { roomId } = await add({ operations: operator });
    const id = await say(operator, roomId, "كلام ما ينفعش");
    await age(id, 24 * 30);
    await expect(removeMessage(boss, id)).rejects.toThrow("إنت كتبتها");
    expect(await seen(gm, roomId, id)).toMatchObject({ canEdit: false, canRemove: true });
    await removeMessage(gm, id);
    expect(await seen(operator, roomId, id)).toMatchObject({ removed: "management", body: "" });

    const direct = await openDirect(gm, seller.id);
    const private_ = await say(seller, direct, "بيني وبينك");
    expect(await seen(gm, direct, private_)).toMatchObject({ canRemove: false });
    await expect(removeMessage(gm, private_)).rejects.toThrow("إنت كتبتها");
    const theirs = await say(seller, await openDirect(seller, seller2.id), "سر");
    await expect(removeMessage(gm, theirs)).rejects.toThrow("مش موجودة");
    const group = await saveGroup(gm, { name: "مشروع المسح", userIds: [seller.id] });
    await removeMessage(gm, await say(seller, group, "غلط"));
  });
  test("a change and a removal at the same moment leave no words behind", async () => {
    const { roomId } = await add({ operations: operator });
    const id = await say(operator, roomId, "سر");
    await Promise.allSettled([change(operator, id, "سر تاني"), removeMessage(operator, id)]);
    expect(await seen(operator, roomId, id)).toMatchObject({ removed: "author", body: "" });
  });
});

describe("announcements", () => {
  const room = async () => (await roomsOf(gm)).find((r) => r.kind === "announcements")?.id as string;
  const waits = async (a: Actor, id: string) => (await needsYou(a)).find((x) => x.id === id)?.title;
  test("a changed one shows its new words, and asks everyone again only when told to", async () => {
    const id = await say(gm, await room(), "الاجتماع الساعة 10");
    await acknowledge(seller, id);
    await change(gm, id, "الاجتماع الساعة 11");
    expect(await waits(operator, id)).toBe("الاجتماع الساعة 11");
    expect(await waits(seller, id)).toBeUndefined();
    await change(gm, id, "الاجتماع الساعة 12", [], true);
    expect(await waits(seller, id)).toBe("الاجتماع الساعة 12");
    await acknowledge(seller, id);
    // The words may stay: it is only asked again.
    await change(gm, id, "الاجتماع الساعة 12", [], true);
    expect(await waits(seller, id)).toBe("الاجتماع الساعة 12");
  });
  test("a removed one waits for nobody, keeps what others said under it, and takes no more", async () => {
    const roomId = await room();
    const id = await say(gm, roomId, "إعلان بالغلط");
    const reply = await say(seller, roomId, "تمام", { replyToId: id });
    expect(await rung(gm, reply)).toEqual(["chat.reply: تمام"]);
    await change(seller, reply, `@${gm.name} تمام جدًا`, [gm.id]);
    expect(await rung(gm, reply)).toEqual([`chat.reply: @${gm.name} تمام جدًا`]);
    await removeMessage(gm, id);
    expect(await waits(operator, id)).toBeUndefined();
    const shown = (await conversation(operator, roomId, { take: 40 }))?.messages.find((m) => m.id === id);
    expect(shown).toMatchObject({ removed: "author", body: "", replies: [{ author: seller.name }] });
    await expect(say(operator, roomId, "وأنا", { replyToId: id })).rejects.toThrow("مش موجود");
    await acknowledge(operator, id);
    await removeMessage(seller, reply);
    expect(await rung(gm, reply)).toEqual([]);
  });
});
