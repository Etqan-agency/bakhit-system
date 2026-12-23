import { and, asc, eq, gt, inArray, lte, sql } from "drizzle-orm";
import { cairoDay } from "@/lib/dates";
import { isWorkTime, nextOpening } from "@/lib/deadlines";
import { ringing } from "@/lib/needs";
import { bundled, type Letter, letterOf, letterOfMessage } from "@/lib/push";
import { db } from "../db";
import { pushDevices, pushes, sessions } from "../db/schema";
import { deliver } from "../web-push";
import { unreadDirect } from "./chat";
import { deadlineSettings } from "./deadlines";
import { awayToday } from "./leaves";
import { needsYou } from "./needs";
import { actorOf, choicesOf } from "./people";
import { mustSetUp } from "./security";

const BATCH = 500;
const MOST_TRIES = 6;
/** Somebody who has not opened it there for this long has another phone by now. */
const FORGOTTEN_DAYS = 30;

type Due = typeof pushes.$inferSelect;
/** Of what is due, whatever still waits for them. Read by the same rules as the bell, as nobody but themselves. */
async function lettersFor(userId: string, due: Due[]) {
  const actor = await actorOf(userId);
  if (actor?.status !== "active" || (await mustSetUp(actor))) return null;
  const { presence, prefs } = await choicesOf(actor);
  const keys = new Set(due.map((d) => d.itemKey));
  const messageIds = [...keys].filter((k) => k.startsWith("message:")).map((k) => k.slice("message:".length));
  return {
    anytime: prefs.pushAnytime === true,
    read: async (): Promise<Letter[]> => {
      const needs = ringing(await needsYou(actor), presence).filter((n) => keys.has(n.key));
      const words = presence === "dnd" || !messageIds.length ? [] : await unreadDirect(actor, messageIds);
      return [...needs.map(letterOf), ...words.map(letterOfMessage)];
    },
  };
}

/** Every few seconds, by the worker. Safe to run twice: a device shows the same thing once. Returns how many left. */
export async function sendPushes(now = new Date()): Promise<number> {
  const due = await db.select().from(pushes).where(lte(pushes.dueAt, now)).orderBy(asc(pushes.dueAt)).limit(BATCH);
  if (!due.length) return 0;
  const [{ off }, leaves] = await Promise.all([deadlineSettings(), awayToday(db, cairoDay(now))]);
  const away = new Set(leaves.map((l) => l.userId));
  let sent = 0;
  for (const [userId, rows] of Map.groupBy(due, (d) => d.userId)) {
    // Not what was asked for again in the meantime
    const these = and(
      eq(pushes.userId, userId),
      lte(pushes.dueAt, now),
      inArray(
        pushes.itemKey,
        rows.map((r) => r.itemKey),
      ),
    );
    const person = await lettersFor(userId, rows);
    // BR-30: outside working hours and on leave it waits for the next morning, unless they want it anyway.
    if (person && !person.anytime && (away.has(userId) || !isWorkTime(now, off))) {
      await db
        .update(pushes)
        .set({ dueAt: nextOpening(now, off) })
        .where(these);
      continue;
    }
    const letters = person ? bundled(await person.read()) : [];
    const devices = letters.length
      ? await db
          .select({ device: pushDevices })
          .from(pushDevices)
          .innerJoin(sessions, eq(sessions.id, pushDevices.sessionId))
          .where(
            and(
              eq(pushDevices.userId, userId),
              gt(sessions.updatedAt, new Date(now.getTime() - FORGOTTEN_DAYS * 86_400_000)),
            ),
          )
      : [];
    const results = await Promise.all(
      devices.map(async ({ device }) => {
        for (const letter of letters) {
          const result = await deliver(device, letter);
          if (result === "gone") await db.delete(pushDevices).where(eq(pushDevices.id, device.id));
          if (result !== "sent") return result;
          sent++;
        }
        return "sent" as const;
      }),
    );
    const again = results.includes("later") && rows.every((r) => r.attempts < MOST_TRIES);
    if (again) {
      // 1, 2, 4 ... minutes. Devices that already have it replace it without a sound.
      await db
        .update(pushes)
        .set({
          attempts: sql`${pushes.attempts} + 1`,
          dueAt: sql`${now.toISOString()}::timestamptz + interval '1 minute' * power(2, ${pushes.attempts})`,
        })
        .where(these);
    } else await db.delete(pushes).where(these);
  }
  return sent;
}
