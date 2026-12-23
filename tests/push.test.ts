import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { cairoDay } from "@/lib/dates";
import { isWorkTime, nextOpening } from "@/lib/deadlines";
import type { Actor } from "@/lib/policy";
import type { Letter } from "@/lib/push";
import { db, pool } from "@/server/db";
import {
  customerOwners,
  customers,
  leaves,
  messages,
  notifications,
  pushDevices,
  pushes,
  sessions,
  snoozes,
  users,
} from "@/server/db/schema";
import { openDirect, readRoom, saveGroup, sendMessage } from "@/server/domain/chat";
import { editMessage, removeMessage } from "@/server/domain/messages";
import { addNote, answerNote, needsYou, wakeNeeds } from "@/server/domain/needs";
import { notify, readNotice } from "@/server/domain/notices";
import { setPrefs, setPresence } from "@/server/domain/people";
import { addDevice, removeDevice, tryDevice } from "@/server/domain/push";
import { sendPushes } from "@/server/domain/pushing";
import { endOtherSessions, otherSessions } from "@/server/domain/security";
import { isPushService, pushKey } from "@/server/web-push";
import { actorFor } from "./actor";

const OFF = [5, 6];
/** In the middle of a coming working day, and that same evening */
const WORK = new Date(nextOpening(new Date(), OFF).getTime() + 3 * 3_600_000);
const NIGHT = new Date(WORK.getTime() + 11 * 3_600_000);

let gm: Actor;
let seller: Actor;
let seller2: Actor;
let customerId: string;
beforeAll(async () => {
  [gm, seller, seller2] = (await Promise.all(["gm", "sales", "sales2"].map(actorFor))) as [Actor, Actor, Actor];
  const [customer] = await db.insert(customers).values({ name: "عميل الإشعارات", stage: "sales" }).returning();
  customerId = customer?.id as string;
  await db.insert(customerOwners).values({ customerId, slot: "sales", userId: seller.id });
});

/** A browser with keys of its own, and the service that takes messages for it */
let n = 0;
async function phone(who: Actor, updatedAt = new Date()) {
  const curve = createECDH("prime256v1");
  const publicKey = curve.generateKeys();
  const secret = randomBytes(16);
  const endpoint = `https://fcm.googleapis.com/fcm/send/${++n}`;
  const [session] = await db
    .insert(sessions)
    .values({
      userId: who.id,
      token: randomBytes(16).toString("hex"),
      expiresAt: new Date(Date.now() + 1e8),
      updatedAt,
    })
    .returning();
  const device = { endpoint, p256dh: publicKey.toString("base64url"), auth: secret.toString("base64url") };
  const sessionId = session?.id as string;
  await addDevice(who, sessionId, device);
  /** RFC 8291, from the side of the browser */
  const open = (body: Buffer): Letter => {
    const salt = body.subarray(0, 16);
    const length = body[20] as number;
    const sender = body.subarray(21, 21 + length);
    const sealed = body.subarray(21 + length);
    const info = Buffer.concat([Buffer.from("WebPush: info\0"), publicKey, sender]);
    const shared = Buffer.from(hkdfSync("sha256", curve.computeSecret(sender), secret, info, 32));
    const key = Buffer.from(hkdfSync("sha256", shared, salt, "Content-Encoding: aes128gcm\0", 16));
    const nonce = Buffer.from(hkdfSync("sha256", shared, salt, "Content-Encoding: nonce\0", 12));
    const cipher = createDecipheriv("aes-128-gcm", key, nonce);
    cipher.setAuthTag(sealed.subarray(-16));
    const plain = Buffer.concat([cipher.update(sealed.subarray(0, -16)), cipher.final()]);
    return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString());
  };
  return { endpoint, sessionId, device, open, got: [] as Letter[], status: 201 };
}
type Phone = Awaited<ReturnType<typeof phone>>;
let phones: Phone[] = [];
let asked: { url: string; headers: Record<string, string> }[] = [];
const withPhone = async (who: Actor, updatedAt?: Date) => {
  const p = await phone(who, updatedAt);
  phones.push(p);
  return p;
};

beforeEach(() => {
  phones = [];
  asked = [];
  vi.stubGlobal("fetch", async (url: string, init: { headers: Record<string, string>; body: Uint8Array }) => {
    asked.push({ url, headers: init.headers });
    const to = phones.find((p) => p.endpoint === url);
    if (!to) throw new Error(`Nobody is at ${url}`);
    if (to.status === 201) to.got.push(to.open(Buffer.from(init.body)));
    return new Response(null, { status: to.status });
  });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await db.delete(pushes);
  await db.delete(pushDevices);
  await db.delete(notifications).where(inArray(notifications.userId, [seller.id, seller2.id]));
  await db
    .update(users)
    .set({ presence: "available", prefs: {} })
    .where(inArray(users.id, [seller.id, seller2.id]));
});
afterAll(() => pool.end());

const tell = (text: string, important = false) =>
  db.transaction((tx) =>
    notify(tx, gm, [seller.id], { type: "nudge", customerId: null, data: { by: gm.name, text }, important }),
  );
const queued = () => db.$count(pushes);

describe("what reaches a phone", () => {
  test("the same as the bell, encrypted for that phone and signed by this server", async () => {
    const p = await withPhone(seller);
    await tell("كلّم مطعم الندى");
    expect(await sendPushes(new Date()), "not before its few seconds are over").toBe(0);
    expect(await sendPushes(WORK)).toBe(1);
    expect(p.got).toEqual([
      {
        title: "عبدالله بخيت",
        body: `${gm.name} بيفكّرك: كلّم مطعم الندى`,
        href: "/board",
        tag: expect.stringMatching(/^notice:/),
      },
    ]);
    expect(await queued()).toBe(0);
    expect(await sendPushes(WORK)).toBe(0);

    const [, token = "", key] = /^vapid t=(.+), k=(.+)$/.exec(asked[0]?.headers.Authorization as string) ?? [];
    expect(key).toBe(pushKey);
    const [head, claims = "", signature = ""] = token.split(".");
    const raw = Buffer.from(pushKey, "base64url");
    const [x, y] = [raw.subarray(1, 33), raw.subarray(33)].map((b) => b.toString("base64url"));
    const signer = createPublicKey({ key: { kty: "EC", crv: "P-256", x, y }, format: "jwk" });
    const signed = Buffer.from(`${head}.${claims}`);
    expect(
      verify("sha256", signed, { key: signer, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url")),
    ).toBe(true);
    expect(JSON.parse(Buffer.from(claims, "base64url").toString()).aud).toBe("https://fcm.googleapis.com");
  });

  test("nothing that was seen meanwhile, and nothing is kept for who has no phone here", async () => {
    await tell("محدش هيسمع");
    expect(await queued()).toBe(0);
    const p = await withPhone(seller);
    await tell("اتقرت");
    for (const need of await needsYou(seller)) if (need.kind === "notice") await readNotice(seller, need.id);
    await sendPushes(WORK);
    expect(p.got).toEqual([]);
    expect(await queued()).toBe(0);
  });

  test("BR-17: of a note only that there is one", async () => {
    const [mine, theirs] = [await withPhone(seller), await withPhone(gm)];
    await addNote(gm, { customerId, toUserId: seller.id, kind: "question", body: "العميل ده صعب؟" });
    await sendPushes(WORK);
    expect(mine.got).toMatchObject([{ title: `سؤال من ${gm.name}`, body: "عميل الإشعارات" }]);
    const note = (await needsYou(seller)).find((x) => x.kind === "note" && x.title === "العميل ده صعب؟");
    await answerNote(seller, { id: note?.id as string, reply: "صعب جدا" });
    await sendPushes(WORK);
    expect(theirs.got).toMatchObject([{ title: "عميل الإشعارات", body: `${seller.name} رد على ملاحظتك` }]);
  });

  test("a private message, unless it was read or taken back; a group only when called by name", async () => {
    const p = await withPhone(seller2);
    const roomId = await openDirect(seller, seller2.id);
    const say = (body: string, to = roomId, mentions: string[] = []) =>
      sendMessage(seller, { roomId: to, body, mentions, replyToId: null });
    await say("فاضي نتكلم؟");
    await sendPushes(WORK);
    expect(p.got).toEqual([
      { title: seller.name, body: "فاضي نتكلم؟", href: `/chat/${roomId}`, tag: `chat:${roomId}` },
    ]);
    await say("اتقرت قبل ما تتبعت");
    await readRoom(seller2, roomId);
    await say("اتمسحت قبل ما تتبعت");
    const [last] = await db.select().from(messages).where(eq(messages.body, "اتمسحت قبل ما تتبعت"));
    await removeMessage(seller, last?.id as string);
    await sendPushes(WORK);
    expect(p.got).toHaveLength(1);
    await say("شوف دي", roomId, [seller2.id]);
    await sendPushes(WORK);
    expect(p.got, "once, not as a message and a call").toHaveLength(2);

    const group = await saveGroup(gm, { name: "جروب الإشعارات", userIds: [seller.id, seller2.id] });
    await db.delete(pushes);
    await say("كلام للكل", group as string);
    await sendPushes(WORK);
    expect(p.got).toHaveLength(2);
    // The other tests count what is unread.
    for (const id of [roomId, group as string]) await readRoom(seller2, id);
  });

  test("an announcement to everybody, and again when its meaning changed", async () => {
    const [one, two, own] = [await withPhone(seller), await withPhone(seller2), await withPhone(gm)];
    const room = await db.query.rooms.findFirst({ where: (r, { eq }) => eq(r.kind, "announcements") });
    await sendMessage(gm, { roomId: room?.id as string, body: "اجتماع 10", mentions: [], replyToId: null });
    await sendPushes(WORK);
    for (const p of [one, two]) expect(p.got).toMatchObject([{ title: "إعلان من الإدارة", body: "اجتماع 10" }]);
    expect(own.got).toEqual([]);
    const [news] = await db.select().from(messages).where(eq(messages.body, "اجتماع 10"));
    const id = news?.id as string;
    await editMessage(gm, { id, body: "اجتماع 10 ونص", mentions: [], again: false });
    expect(await queued()).toBe(0);
    await editMessage(gm, { id, body: "اجتماع 11", mentions: [], again: true });
    await sendPushes(WORK);
    expect(one.got[1]).toMatchObject({ body: "اجتماع 11", tag: one.got[0]?.tag });
    await removeMessage(gm, id);
  });

  test("what was put off comes back to the phone too", async () => {
    const p = await withPhone(seller);
    await tell("بعد شوية");
    const need = (await needsYou(seller)).find((x) => x.kind === "notice");
    await db.delete(pushes);
    const itemKey = need?.key as string;
    await db.insert(snoozes).values([
      { userId: seller.id, itemKey, until: new Date(Date.now() - 1000) },
      { userId: seller.id, itemKey: "now:deal:1", until: new Date(Date.now() - 1000) },
    ]);
    await wakeNeeds();
    await sendPushes(WORK);
    expect(p.got.filter((l) => l.tag === itemKey)).toHaveLength(1);
  });
});

describe("BR-30: when", () => {
  test("the next working day", () => {
    const at = (iso: string) => nextOpening(new Date(iso), OFF).toISOString();
    // 23 December 2026 is a Wednesday, and Cairo is two hours ahead.
    expect(at("2026-12-23T03:00:00Z")).toBe("2026-12-23T06:00:00.000Z");
    expect(at("2026-12-23T19:00:00Z")).toBe("2026-12-24T06:00:00.000Z");
    expect(at("2026-12-24T19:00:00Z")).toBe("2026-12-27T06:00:00.000Z");
    expect(at("2026-12-25T10:00:00Z")).toBe("2026-12-27T06:00:00.000Z");
    expect(isWorkTime(nextOpening(new Date(), OFF), OFF)).toBe(true);
  });

  test("at night it waits for the morning, and then comes as one", async () => {
    const p = await withPhone(seller);
    for (const text of ["1", "2", "3", "4"]) await tell(text);
    await sendPushes(NIGHT);
    expect(p.got).toEqual([]);
    const morning = nextOpening(NIGHT, OFF);
    const waiting = await db.select().from(pushes);
    expect(waiting.map((w) => w.dueAt)).toEqual(Array(4).fill(morning));
    await sendPushes(morning);
    expect(p.got).toMatchObject([{ title: "4 حاجات مستنياك", href: "/board" }]);
  });

  test("unless they want it anyway, or it is a day of leave", async () => {
    const p = await withPhone(seller);
    await db.insert(leaves).values({ userId: seller.id, startsOn: cairoDay(WORK), endsOn: cairoDay(WORK) });
    await tell("في الإجازة");
    await sendPushes(WORK);
    expect(p.got).toEqual([]);
    await setPrefs(seller, { pushAnytime: true });
    await db.update(pushes).set({ dueAt: new Date() });
    await sendPushes(NIGHT);
    expect(p.got).toHaveLength(1);
    await db.delete(leaves).where(and(eq(leaves.userId, seller.id), eq(leaves.startsOn, cairoDay(WORK))));
  });

  test("«لا تزعج» lets only the important through", async () => {
    const p = await withPhone(seller);
    await setPresence(seller, "dnd");
    await tell("عادي");
    await tell("مهم", true);
    await sendPushes(WORK);
    expect(p.got.map((l) => l.body)).toEqual([`${gm.name} بيفكّرك: مهم`]);
  });
});

describe("the devices", () => {
  test("only the services of the browsers are ever contacted", async () => {
    for (const bad of [
      "http://fcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
      "https://fcm.googleapis.com.example.com/x",
      "https://localhost/x",
      "https://user@169.254.169.254/x",
      "not an address",
    ])
      expect(isPushService(bad), bad).toBe(false);
    for (const good of [
      "https://updates.push.services.mozilla.com/wpush/v2/x",
      "https://web.push.apple.com/x",
      "https://wns2-am3p.notify.windows.com/w/?token=x",
    ])
      expect(isPushService(good), good).toBe(true);
    const p = await withPhone(seller);
    await expect(
      addDevice(seller, p.sessionId, { ...p.device, endpoint: "https://intranet.example.com" }),
    ).rejects.toThrow("مش مدعوم");
  });

  test("one that is gone is forgotten, and one that cannot be reached is tried again", async () => {
    const [gone, busy, fine] = [await withPhone(seller), await withPhone(seller), await withPhone(seller)];
    gone.status = 410;
    busy.status = 503;
    await tell("لازم يوصل");
    await sendPushes(WORK);
    expect(fine.got).toHaveLength(1);
    expect(await db.$count(pushDevices, eq(pushDevices.userId, seller.id))).toBe(2);
    busy.status = 201;
    expect(await sendPushes(WORK), "not at once").toBe(0);
    await sendPushes(new Date(WORK.getTime() + 61_000));
    expect(busy.got).toHaveLength(1);
    expect(fine.got[1]?.tag, "the same thing, so nothing new on the screen").toBe(fine.got[0]?.tag);
    expect(await queued()).toBe(0);

    busy.status = 503;
    await tell("مفيش فايدة");
    for (let i = 0; i < 9; i++) await sendPushes(new Date(WORK.getTime() + 3 * 3_600_000 + i * 1000)).catch(() => {});
    for (let i = 1; i < 9; i++) {
      await db.update(pushes).set({ dueAt: WORK });
      await sendPushes(WORK);
    }
    expect(await queued(), "it gives up in the end").toBe(0);
  });

  test("it goes with the session, whoever ends it", async () => {
    const p = await withPhone(seller);
    await db.delete(sessions).where(eq(sessions.id, p.sessionId));
    expect(await db.$count(pushDevices)).toBe(0);

    // A phone whose sign-in ran out still counts, and can still be cut off.
    const old = await withPhone(seller);
    await db
      .update(sessions)
      .set({ expiresAt: new Date(0) })
      .where(eq(sessions.id, old.sessionId));
    const here = await withPhone(seller);
    expect(await otherSessions(seller, here.sessionId)).toBeGreaterThan(0);
    await endOtherSessions(seller, here.sessionId);
    expect((await db.select().from(pushDevices)).map((d) => d.endpoint)).toEqual([here.endpoint]);
  });

  test("a shared computer tells whoever signed in last, and an unused one falls silent", async () => {
    const p = await withPhone(seller);
    const next = await phone(seller2);
    await addDevice(seller2, next.sessionId, p.device);
    await tell("لصاحبه الأول");
    await sendPushes(WORK);
    expect(p.got).toEqual([]);
    await removeDevice(seller, p.endpoint);
    expect(await db.$count(pushDevices, eq(pushDevices.endpoint, p.endpoint)), "not theirs to remove").toBe(1);

    const old = await withPhone(seller, new Date(Date.now() - 40 * 86_400_000));
    await tell("جهاز قديم");
    await sendPushes(WORK);
    expect(old.got).toEqual([]);
  });

  test("a test goes to that device at once", async () => {
    const p = await withPhone(seller);
    await tryDevice(seller, p.endpoint);
    expect(p.got).toMatchObject([{ tag: "test", always: true }]);
    await expect(tryDevice(seller2, p.endpoint)).rejects.toThrow("مش متسجّل");
    p.status = 503;
    await expect(tryDevice(seller, p.endpoint)).rejects.toThrow("ما اتبعتش");
  });

  test("somebody who left hears nothing", async () => {
    const p = await withPhone(seller);
    await tell("بعد ما مشي");
    await db.update(users).set({ status: "disabled" }).where(eq(users.id, seller.id));
    await sendPushes(WORK);
    await db.update(users).set({ status: "active" }).where(eq(users.id, seller.id));
    expect(p.got).toEqual([]);
    expect(await queued()).toBe(0);
  });
});
