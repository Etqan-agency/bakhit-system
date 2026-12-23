/**
 * Turns two-step sign-in off for somebody who lost their phone and their backup codes, when no manager can do it from
 * the members page. `--all` is for after AUTH_SECRET changed: nobody's codes can be read any more.
 * On the server: `deploy/crm unlock`.
 */
import { pool } from "../src/server/db";
import { unlock } from "../src/server/domain/security";

const who = process.argv[2];
if (!who || (who !== "--all" && !who.includes("@"))) {
  console.error("Usage: unlock <email> | --all");
  process.exit(1);
}
const done = await unlock(who === "--all" ? null : who);
await pool.end();
console.log(done.length ? `اتصفّر الدخول بخطوتين لـ:\n${done.join("\n")}` : "محدش بالبريد ده مشغّل الدخول بخطوتين.");
if (!done.length && who !== "--all") process.exit(1);
