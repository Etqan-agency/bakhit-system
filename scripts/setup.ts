/**
 * The first minute of a new system: the lists and the general manager's account. Refuses to run a second time.
 * On the server: `deploy/crm setup`. Everybody else joins from the sign-in page or by invitation.
 */
import { randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { z } from "zod";
import { db, pool } from "../src/server/db";
import * as t from "../src/server/db/schema";
import { fillLists } from "./lists";

const input = z.object({ email: z.email().toLowerCase(), name: z.string().trim().min(3) }).safeParse({
  email: process.argv[2],
  name: process.argv.slice(3).join(" "),
});
if (!input.success) {
  console.error("Usage: setup <email of the general manager> <full name>");
  process.exit(1);
}
const { email, name } = input.data;
const password = randomBytes(12).toString("base64url");
const hash = await hashPassword(password);

const made = await db.transaction(async (tx) => {
  // Two at once would both see an empty table.
  await tx.execute("lock table users in exclusive mode");
  if (await tx.$count(t.users)) return false;
  await fillLists(tx);
  const [gm] = await tx
    .insert(t.users)
    .values({ name, email, emailVerified: true, status: "active", level: "gm", approvedAt: new Date() })
    .returning();
  if (!gm) throw new Error("Insert returned nothing.");
  await tx.insert(t.accounts).values({ userId: gm.id, accountId: gm.id, providerId: "credential", password: hash });
  await tx.insert(t.userFunctions).values({ userId: gm.id, function: "management" });
  return true;
});
await pool.end();
if (!made) {
  console.error("There are accounts already, so nothing was changed.");
  process.exit(1);
}
console.log(`\nالسيستم جاهز.\n  البريد:       ${email}\n  كلمة المرور:  ${password}\n`);
console.log("احفظها دلوقتي، مش هتظهر تاني. تقدر تغيّرها من «نسيت كلمة المرور؟» في صفحة الدخول.");
