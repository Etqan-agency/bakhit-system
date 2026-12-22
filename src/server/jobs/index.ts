import type { PgBoss } from "pg-boss";
import { TIME_ZONE } from "@/lib/dates";
import { remindQuietDeals } from "../domain/customers";
import { wakeNeeds } from "../domain/needs";
import { expireInvitations } from "../domain/people";
import { openReports } from "../domain/reports";
import { alertRenewals, closeRefused, startSubscriptions } from "../domain/subscriptions";

/** `today` is a Cairo day. Only `pnpm job` ever passes another one, to see what a later day will bring. */
type Job = { name: string; what: string; cron: string; run: (today?: string) => Promise<unknown>; quiet?: true };

/** Times are Cairo time. Each job must be safe to run twice: they also run whenever the worker starts. */
export const JOBS: Job[] = [
  { name: "invitations.expire", what: "الدعوات القديمة تنتهي", cron: "5 0 * * *", run: () => expireInvitations() },
  { name: "subscriptions.start", what: "الاشتراك يبدأ بعد 14 يوم", cron: "10 0 * * *", run: startSubscriptions },
  { name: "subscriptions.close", what: "اللي رفض التجديد يتقفل", cron: "20 0 * * *", run: closeRefused },
  { name: "reports.open", what: "تقارير الشهر اللي فات تتفتح", cron: "0 1 1-3 * *", run: openReports },
  { name: "needs.wake", what: "التذكيرات والمؤجّل يرجعوا", cron: "* * * * *", run: () => wakeNeeds(), quiet: true },
  { name: "deals.quiet", what: "صفقات محدش كلّم أصحابها", cron: "5 9 * * *", run: remindQuietDeals },
  { name: "renewals.alert", what: "تنبيهات 30 و15 و7 أيام", cron: "0 9 * * *", run: alertRenewals },
];

export async function registerJobs(boss: PgBoss) {
  for (const job of JOBS) {
    await boss.createQueue(job.name);
    await boss.schedule(job.name, job.cron, null, { tz: TIME_ZONE });
    await boss.work(job.name, async () => {
      const result = await job.run();
      if (!job.quiet) console.log(`[worker] ${job.name}`, result ?? "done");
    });
    // The machine may have been off at midnight.
    await boss.send(job.name);
  }
  return JOBS.length;
}
