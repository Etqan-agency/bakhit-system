import { readdirSync, readFileSync } from "node:fs";
import { mkdtemp, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, test, vi } from "vitest";
import { reportLetter } from "@/lib/report";
import { auth } from "@/server/auth";
import { db, pool } from "@/server/db";
import { accounts, customerOwners, employeeNotes, users } from "@/server/db/schema";
import { customerStory } from "@/server/domain/customer-file";
import { addNote } from "@/server/domain/needs";
import { actorOf } from "@/server/domain/people";
import { checkBackups } from "@/server/jobs/backups";

afterAll(() => pool.end());
afterEach(() => vi.unstubAllGlobals());

/** Every source file of the server and the pages, by path */
const sources = Object.fromEntries(
  readdirSync("src", { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => [f, readFileSync(join("src", f), "utf8")]),
);

test("every link is the one of the app, which does not ask the server before it is pressed", () => {
  const own = Object.keys(sources).filter((f) => /import (?!\{)[^;]*from "next\/link"/.test(sources[f] as string));
  expect(own).toEqual(["ui/link.tsx"]);
});

describe("BR-17: internal notes never reach a customer", () => {
  test("only the board and the internal file ever read them", () => {
    const readers = Object.keys(sources).filter((f) => /\bemployeeNotes\b|employee_notes/.test(sources[f] as string));
    // A new name here has to be a screen for employees. Never a letter, a report, or an answer to the website.
    expect(readers.sort()).toEqual([
      "server/db/schema/teamwork.ts",
      "server/domain/customer-file.ts",
      "server/domain/day.ts",
      "server/domain/needs.ts",
    ]);
  });
  test("the text for the customer holds the three parts of the report, whatever else comes with it", () => {
    const row = { performance: "زاد الظهور", workDone: "", recommendations: "صور جديدة", returnNote: "العميل ده صعب" };
    expect(reportLetter("مطعم التجربة", "2026-11-01", row)).toBe(
      "تقرير نوفمبر 2026 - مطعم التجربة\n\n*الأداء*\nزاد الظهور\n\n*التوصيات*\nصور جديدة",
    );
  });
  test("a note stays out of the story of the customer", async () => {
    const [owned] = await db
      .select({ customerId: customerOwners.customerId, userId: customerOwners.userId })
      .from(customerOwners)
      .innerJoin(users, and(eq(users.id, customerOwners.userId), eq(users.level, "employee")))
      .limit(1);
    const [boss] = await db.select({ id: users.id }).from(users).where(eq(users.level, "gm"));
    const gm = await actorOf(boss?.id as string);
    if (!owned || !gm) throw new Error("The seed changed.");
    const body = `سر داخلي ${Date.now()}`;
    await addNote(gm, { customerId: owned.customerId, toUserId: owned.userId, kind: "alert", body });
    expect(JSON.stringify(await customerStory(owned.customerId, 500))).not.toContain(body);
    await db.delete(employeeNotes).where(eq(employeeNotes.body, body));
  });
});

describe("BR-19: a password of eight or more that never leaked, and a proven address", () => {
  const email = () => `br19-${crypto.randomUUID().slice(0, 8)}@abdallah-bakhit.com`;
  const join = (address: string, password: string) =>
    auth.api.signUpEmail({ body: { email: address, password, name: "تجربة القاعدة" } });
  /** The list of leaked passwords, without the internet. It is asked with the first five letters of the hash only. */
  const leaked = async (...passwords: string[]) => {
    const hashes = await Promise.all(
      passwords.map(async (p) => {
        const hash = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(p));
        return Buffer.from(hash).toString("hex").toUpperCase();
      }),
    );
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = input instanceof Request ? input.url : String(input);
      asked.push(url);
      const start = url.split("/").pop() as string;
      return new Response(
        hashes
          .filter((h) => h.startsWith(start))
          .map((h) => `${h.slice(5)}:42`)
          .join("\n"),
      );
    });
    return asked;
  };
  const exists = (address: string) => db.$count(users, eq(users.email, address));

  test("seven characters are refused", async () => {
    await leaked();
    const address = email();
    await expect(join(address, "Ab3!xyz")).rejects.toMatchObject({ body: { code: "PASSWORD_TOO_SHORT" } });
    expect(await exists(address)).toBe(0);
  });
  test("a leaked one is refused, and it is never sent out to be checked", async () => {
    const asked = await leaked("password123");
    const address = email();
    await expect(join(address, "password123")).rejects.toMatchObject({ body: { code: "PASSWORD_COMPROMISED" } });
    expect(await exists(address)).toBe(0);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatch(/\/range\/[0-9A-F]{5}$/i);
  });
  test("a good one makes an account that cannot sign in until the address is proven", async () => {
    await leaked("password123");
    const address = email();
    const password = `Safe-${crypto.randomUUID()}`;
    await join(address, password);
    await expect(auth.api.signInEmail({ body: { email: address, password } })).rejects.toMatchObject({
      body: { code: "EMAIL_NOT_VERIFIED" },
    });
    const [made] = await db.select().from(users).where(eq(users.email, address));
    expect(made).toMatchObject({ status: "pending", level: "employee", emailVerified: false });
    const [kept] = await db
      .select()
      .from(accounts)
      .where(eq(accounts.userId, made?.id as string));
    expect(kept?.password).not.toContain(password);
    await db.delete(users).where(eq(users.email, address));
  });
});

describe("BR-20: every important change is in the history", () => {
  /** What changes something without a line in the history, and why that is right */
  const SILENT: Record<string, string> = {
    // Written down by whoever calls them
    ...Object.fromEntries(
      ["addEntry", "renameEntry", "switchEntry", "moveEntry", "moveTo", "handOver", "withUpload"].map((f) => [
        f,
        "caller",
      ]),
    ),
    ...Object.fromEntries(
      ["openOnboarding", "requireForBranch", "planPayments", "applyTerms", "openReports"].map((f) => [f, "caller"]),
    ),
    // Conversations, and what they keep, are a record themselves
    ...Object.fromEntries(
      ["seen", "readRoom", "openDirect", "saveGroup", "acknowledge", "editMessage"].map((f) => [f, "chat"]),
    ),
    ...Object.fromEntries(["addNote", "answerNote"].map((f) => [f, "BR-17: kept apart"])),
    // One person's own desk
    ...Object.fromEntries(
      ["snooze", "wakeNeeds", "addReminder", "finishReminder", "notify", "readNotice", "readAllNotices"].map((f) => [
        f,
        "own",
      ]),
    ),
    ...Object.fromEntries(
      ["setPresence", "setPrefs", "saveView", "removeView", "remindQuietDeals"].map((f) => [f, "own"]),
    ),
    // Which devices are trusted and signed in is each one's own; what they were trusted for is recorded.
    ...Object.fromEntries(["forgetDevices", "endOtherSessions"].map((f) => [f, "own"])),
    // What is on its way to a phone follows a change that was recorded itself.
    ...Object.fromEntries(["put", "sendPushes", "addDevice", "removeDevice"].map((f) => [f, "own"])),
    // BR-22: `tell`, which both of them end with, writes it down.
    ...Object.fromEntries(["correctShift", "removeShift"].map((f) => [f, "tell"])),
    // BR-21: a clock is a record itself. Changing one afterwards is what gets written down.
    ...Object.fromEntries(["begin", "stop", "leave", "startTimer", "stopTimersOn"].map((f) => [f, "clock"])),
    // The invitation itself is recorded; sending it again or letting it lapse is not news
    resendInvitation: "invitation",
    expireInvitations: "invitation",
  };
  test("a function that writes also records, or is on the list with a reason", () => {
    const silent = Object.entries(sources)
      .filter(([file]) => file.startsWith("server/domain/"))
      .flatMap(([, text]) => text.split(/\n(?=(?:export )?(?:async )?(?:function|const) )/))
      .filter((part) => /\.(insert|update|delete)\(/.test(part) && !part.includes("recordEvent("))
      .map((part) => /(?:function|const) (\w+)/.exec(part)?.[1] as string);
    expect(silent.sort()).toEqual(Object.keys(SILENT).sort());
  });
  test("nothing outside the domain writes to the database", () => {
    const outside = Object.entries(sources)
      .filter(([file]) => /^(app|features|ui|lib)\//.test(file))
      .filter(([, text]) => /@\/server\/db"/.test(text) && /\.(insert|update|delete)\(/.test(text));
    expect(outside.map(([file]) => file)).toEqual([]);
  });
  test("every kind of entry is really recorded somewhere", () => {
    const kinds = [...(sources["lib/events.ts"] as string).matchAll(/^ {2}"([a-z_]+\.[a-z_]+)":/gm)].map((m) => m[1]);
    const server = Object.entries(sources)
      .filter(([file]) => file.startsWith("server/"))
      .map(([, text]) => text)
      .join("\n");
    expect(kinds.length).toBeGreaterThan(50);
    expect(kinds.filter((kind) => !server.includes(`"${kind}"`))).toEqual([]);
  });
});

test("the general manager hears when the backups stop", async () => {
  const dir = await mkdtemp(join(tmpdir(), "backups-"));
  expect(await checkBackups(undefined)).toBe("no backups here");
  expect(await checkBackups(dir)).toBe("too old");
  await writeFile(join(dir, "last-success"), "");
  expect(await checkBackups(dir)).toBe("fine");
  const old = new Date(Date.now() - 31 * 3_600_000);
  await utimes(join(dir, "last-success"), old, old);
  expect(await checkBackups(dir)).toBe("too old");
});
