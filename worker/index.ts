import { setTimeout as pause } from "node:timers/promises";
import { PgBoss } from "pg-boss";
import { sendPushes } from "@/server/domain/pushing";
import { env } from "@/server/env";
import { registerJobs } from "@/server/jobs";

const boss = new PgBoss(env.DATABASE_URL);
boss.on("error", (error) => console.error("[worker]", error));
await boss.start();
console.log(`[worker] ready, ${await registerJobs(boss)} scheduled job(s)`);

/** Notifications to phones do not wait for the next minute. */
const BETWEEN_PUSHES = 5_000;
let stopping = false;
(async () => {
  while (!stopping) {
    await sendPushes().catch((error) => console.error("[push]", error));
    await pause(BETWEEN_PUSHES, undefined, { ref: false });
  }
})();

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    stopping = true;
    await boss.stop();
    process.exit(0);
  });
}
