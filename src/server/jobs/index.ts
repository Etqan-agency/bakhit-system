import type { PgBoss } from "pg-boss";
import { TIME_ZONE } from "@/lib/dates";
import { expireInvitations } from "../domain/people";

type Job = { name: string; cron: string; run: () => Promise<unknown> };

/** Times are Cairo time. Each job must be safe to run twice. */
const jobs: Job[] = [{ name: "invitations.expire", cron: "5 0 * * *", run: () => expireInvitations() }];

export async function registerJobs(boss: PgBoss) {
  for (const job of jobs) {
    await boss.createQueue(job.name);
    await boss.schedule(job.name, job.cron, null, { tz: TIME_ZONE });
    await boss.work(job.name, async () => {
      const result = await job.run();
      console.log(`[worker] ${job.name}`, result ?? "done");
    });
  }
  return jobs.length;
}
