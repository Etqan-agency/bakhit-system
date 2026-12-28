import { stat } from "node:fs/promises";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { users } from "../db/schema";
import { env } from "../env";
import { sendLetter } from "../mail";

/** A night and a bit: one that is only running late is no reason to write to anybody. */
const TOO_OLD = 30 * 3_600_000;

/** Backups that stop make no noise, and nobody finds out until they need one. So the general managers get a letter. */
export async function checkBackups(dir = env.BACKUP_DIR, now = Date.now()) {
  if (!dir) return "no backups here";
  const last = await stat(join(dir, "last-success")).catch(() => null);
  if (last && now - last.mtimeMs < TOO_OLD) return "fine";
  const managers = await db
    .select({ email: users.email })
    .from(users)
    .where(and(eq(users.level, "gm"), eq(users.status, "active")));
  for (const { email } of managers) {
    await sendLetter({
      to: email,
      subject: "النسخ الاحتياطي واقف",
      heading: "النسخ الاحتياطي واقف",
      body: "آخر نسخة احتياطية للسيستم عدّى عليها أكتر من يوم. السيستم شغال عادي، بس لازم المسؤول عن السيرفر يراجعها النهارده.",
      button: "افتح السيستم",
      url: env.APP_URL,
      footer: "للمسؤول عن السيرفر، الأمر ده بيوري السبب:",
      command: "./deploy/crm logs backup",
    });
  }
  return "too old";
}
