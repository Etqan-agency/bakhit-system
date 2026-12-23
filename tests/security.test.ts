import { and, desc, eq, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { Actor } from "@/lib/policy";
import { readCode, requiredOf, showCode } from "@/lib/two-factor";
import { auth } from "@/server/auth";
import { db, pool } from "@/server/db";
import { events, notifications, sessions, settings, twoFactors, users, verifications } from "@/server/db/schema";
import { actorOf } from "@/server/domain/people";
import {
  endOtherSessions,
  mustSetUp,
  otherSessions,
  passwordReset,
  resetTwoFactor,
  setTwoFactorFor,
  unlock,
} from "@/server/domain/security";
import { actorFor } from "./actor";
import { testEnv } from "./env";
import { totp } from "./totp";

const PASSWORD = "Bakhit-local-2026";
let gm: Actor;
let salesManager: Actor;
let viewer: Actor;
let onboarding: Actor;
let collections: Actor;
beforeAll(async () => {
  [gm, salesManager, viewer, onboarding, collections] = (await Promise.all(
    ["gm", "sales.manager", "viewer", "onboarding", "collections"].map(actorFor),
  )) as [Actor, Actor, Actor, Actor, Actor];
});
afterAll(async () => {
  await db.delete(settings).where(eq(settings.key, "two_factor_for"));
  await pool.end();
});

/** A browser: keeps its cookies, and calls the same address the app does */
let address = 0;
function browser() {
  const jar = new Map<string, string>();
  const ip = `10.9.0.${++address}`;
  return async (path: string, body?: object) => {
    const response = await auth.handler(
      new Request(`${testEnv.APP_URL}/api/auth${path}`, {
        method: body ? "POST" : "GET",
        body: body && JSON.stringify(body),
        headers: {
          "content-type": "application/json",
          origin: testEnv.APP_URL,
          "x-forwarded-for": ip,
          cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
        },
      }),
    );
    for (const line of response.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line) as unknown as [string, string, string];
      if (/max-age=0/i.test(line)) jar.delete(name);
      else jar.set(name, value);
    }
    // biome-ignore lint/suspicious/noExplicitAny: whatever the library answers
    return { status: response.status, data: (await response.json()) as any };
  };
}
type Browser = ReturnType<typeof browser>;
const enter = (b: Browser, who: Actor) => b("/sign-in/email", { email: who.email, password: PASSWORD });
const inside = async (b: Browser) => Boolean((await b("/get-session")).data);
async function turnOn(who: Actor) {
  const b = browser();
  await enter(b, who);
  const { data } = await b("/two-factor/enable", { password: PASSWORD });
  const secret = new URL(data.totpURI).searchParams.get("secret") as string;
  expect((await b("/two-factor/verify-totp", { code: totp(secret) })).status).toBe(200);
  return { b, secret, codes: data.backupCodes as string[] };
}
const lastEvent = async (userId: string) => {
  const rows = await db.select().from(events).where(like(events.type, "user.two_factor%")).orderBy(desc(events.at));
  return rows.find((e) => (e.data as { userId: string }).userId === userId);
};
const trusted = (who: Actor) =>
  db.$count(verifications, and(eq(verifications.value, who.id), like(verifications.identifier, "trust-device-%")));

test("the built-in update-user endpoint is closed: a name is changed only through admin flows", async () => {
  // Better Auth exposes POST /update-user by default. The app manages names and images only through
  // server/domain/people.ts, so a signed-in person must not be able to rewrite their own name here —
  // otherwise they could impersonate a manager in chat and notices, with no limit and no event.
  const before = (await actorOf(collections.id))?.name;
  const b = browser();
  await enter(b, collections);
  expect(await inside(b)).toBe(true);
  const res = await b("/update-user", { name: "طارق المنشاوي", image: "https://evil.example/x.png" });
  expect(res.status).toBe(404);
  expect((await actorOf(collections.id))?.name).toBe(before);
});

test("a code is read the way people type it", () => {
  expect(readCode("١٢٣ ٤٥٦")).toEqual({ kind: "app", code: "123456" });
  expect(readCode(showCode("01234567"))).toEqual({ kind: "backup", code: "01234567" });
  for (const wrong of ["", "12345", "1234567", "12345a", "123456789"]) expect(readCode(wrong), wrong).toBeNull();
});

describe("signing in", () => {
  test("starting to set it up changes nothing until the app gives a right code", async () => {
    const b = browser();
    await enter(b, viewer);
    expect((await b("/two-factor/enable", { password: "wrong-password" })).data.code).toBe("INVALID_PASSWORD");
    await b("/two-factor/enable", { password: PASSWORD });
    const other = browser();
    await enter(other, viewer);
    expect(await inside(other)).toBe(true);
    expect((await b("/two-factor/verify-totp", { code: "000000" })).data.code).toBe("INVALID_CODE");
    expect((await actorOf(viewer.id))?.twoFactor).toBe(false);
  });

  test("then the password alone opens nothing", async () => {
    const { b, secret, codes } = await turnOn(viewer);
    expect(await inside(b)).toBe(true);
    expect((await actorOf(viewer.id))?.twoFactor).toBe(true);
    expect(await lastEvent(viewer.id)).toMatchObject({ type: "user.two_factor_on", actorId: viewer.id });
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^\d{8}$/);
    // Neither can be read in the database.
    const [row] = await db.select().from(twoFactors).where(eq(twoFactors.userId, viewer.id));
    expect(row?.secret).not.toContain(secret);
    expect(row?.backupCodes).not.toContain(codes[0]);

    const thief = browser();
    expect((await enter(thief, viewer)).data.twoFactorRedirect).toBe(true);
    expect(await inside(thief)).toBe(false);
    expect((await thief("/two-factor/disable", { password: PASSWORD })).status).toBe(401);
    expect((await thief("/two-factor/verify-totp", { code: totp(secret, 40) })).data.code).toBe("INVALID_CODE");
    expect(await inside(thief)).toBe(false);

    const own = browser();
    await enter(own, viewer);
    expect((await own("/two-factor/verify-totp", { code: totp(secret) })).status).toBe(200);
    expect(await inside(own)).toBe(true);
    // Signing in is not turning it on again.
    expect(await db.$count(events, and(eq(events.type, "user.two_factor_on"), eq(events.actorId, viewer.id)))).toBe(1);
  });

  test("a backup code works once", async () => {
    const [person] = await db.select().from(users).where(eq(users.id, viewer.id));
    const code = (await auth.api.viewBackupCodes({ body: { userId: person?.id as string } })).backupCodes[0] as string;
    const first = browser();
    await enter(first, viewer);
    expect((await first("/two-factor/verify-backup-code", { code })).status).toBe(200);
    expect(await inside(first)).toBe(true);
    const second = browser();
    await enter(second, viewer);
    expect((await second("/two-factor/verify-backup-code", { code })).data.code).toBe("INVALID_BACKUP_CODE");
    expect(await inside(second)).toBe(false);
    expect((await auth.api.viewBackupCodes({ body: { userId: viewer.id } })).backupCodes).toHaveLength(9);
  });

  test("guessing is cut off, each time and altogether", async () => {
    const b = browser();
    await enter(b, viewer);
    const guess = async (b: Browser) => (await b("/two-factor/verify-totp", { code: "000000" })).data.code;
    for (let i = 0; i < 5; i++) expect(await guess(b)).toBe("INVALID_CODE");
    expect(await guess(b)).toBe("TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE");
    const again = browser();
    await enter(again, viewer);
    const seen = [];
    for (let i = 0; i < 5; i++) seen.push(await guess(again));
    expect(seen).toContain("ACCOUNT_TEMPORARILY_LOCKED");
    // A manager who resets it also ends the lock.
    await resetTwoFactor(gm, viewer.id);
    const own = browser();
    await enter(own, viewer);
    expect(await inside(own)).toBe(true);
  });

  test("a trusted device is not asked again, until the password, the phone or the person changes that", async () => {
    const { b, secret } = await turnOn(onboarding);
    const trust = async () => {
      const laptop = browser();
      await enter(laptop, onboarding);
      await laptop("/two-factor/verify-totp", { code: totp(secret), trustDevice: true });
      await laptop("/sign-out", {});
      return laptop;
    };
    const laptop = await trust();
    await enter(laptop, onboarding);
    expect(await inside(laptop)).toBe(true);
    await laptop("/sign-out", {});
    await passwordReset(onboarding.id);
    expect((await enter(laptop, onboarding)).data.twoFactorRedirect).toBe(true);

    const phone = await trust();
    expect(await trusted(onboarding)).toBe(1);
    const here = (await b("/get-session")).data.session.id as string;
    await enter(phone, onboarding);
    expect(await otherSessions(onboarding, here)).toBeGreaterThan(0);
    await endOtherSessions(onboarding, here);
    expect(await otherSessions(onboarding, here)).toBe(0);
    expect(await inside(phone)).toBe(false);
    expect(await inside(b)).toBe(true);
    expect((await enter(phone, onboarding)).data.twoFactorRedirect).toBe(true);

    expect((await b("/two-factor/disable", { password: PASSWORD })).status).toBe(200);
    expect(await lastEvent(onboarding.id)).toMatchObject({ type: "user.two_factor_off", actorId: onboarding.id });
    const plain = browser();
    await enter(plain, onboarding);
    expect(await inside(plain)).toBe(true);
  });
});

describe("the managers", () => {
  test("BR-28: it can be asked of the managers or of everybody", async () => {
    const who = [gm, salesManager, viewer, collections];
    const asked = async () => Promise.all(who.map(mustSetUp));
    expect(await asked()).toEqual([false, false, false, false]);
    await expect(setTwoFactorFor(salesManager, "nobody")).rejects.toThrow();
    await setTwoFactorFor(gm, "managers");
    expect(await asked()).toEqual([true, true, false, false]);
    expect(await mustSetUp({ ...gm, twoFactor: true })).toBe(false);
    await setTwoFactorFor(gm, "everyone");
    expect(await asked()).toEqual([true, true, true, true]);
    await setTwoFactorFor(gm, "nobody");
    expect(await asked()).toEqual([false, false, false, false]);
    expect(requiredOf("managers", "dept_viewer")).toBe(false);
  });

  test("BR-29: only who manages somebody resets them, and they hear of it", async () => {
    await expect(resetTwoFactor(gm, collections.id)).rejects.toThrow("مش مشغّل");
    const { b } = await turnOn(collections);
    for (const other of [collections, viewer, salesManager])
      await expect(resetTwoFactor(other, collections.id)).rejects.toThrow();
    await resetTwoFactor(gm, collections.id);
    expect(await inside(b)).toBe(false);
    expect(await db.$count(sessions, eq(sessions.userId, collections.id))).toBe(0);
    expect(await db.$count(twoFactors, eq(twoFactors.userId, collections.id))).toBe(0);
    expect(await lastEvent(collections.id)).toMatchObject({ type: "user.two_factor_reset", actorId: gm.id });
    const [notice] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, collections.id), eq(notifications.type, "security.reset")));
    expect(notice).toMatchObject({ important: true });
  });

  test("the server itself lets the last manager back in", async () => {
    await turnOn(gm);
    expect(await unlock("nobody@abdallah-bakhit.com")).toEqual([]);
    expect(await unlock(gm.email.toUpperCase())).toEqual([gm.email]);
    expect(await lastEvent(gm.id)).toMatchObject({ type: "user.two_factor_reset", actorId: null });
    const b = browser();
    await enter(b, gm);
    expect(await inside(b)).toBe(true);
    await turnOn(gm);
    await turnOn(collections);
    expect((await unlock(null)).sort()).toEqual([gm.email, collections.email].sort());
  });
});
