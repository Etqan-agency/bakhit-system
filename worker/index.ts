import { PgBoss } from "pg-boss";
import { env } from "@/server/env";
import { registerJobs } from "@/server/jobs";

const boss = new PgBoss(env.DATABASE_URL);
boss.on("error", (error) => console.error("[worker]", error));
await boss.start();
console.log(`[worker] ready, ${await registerJobs(boss)} scheduled job(s)`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await boss.stop();
    process.exit(0);
  });
}
