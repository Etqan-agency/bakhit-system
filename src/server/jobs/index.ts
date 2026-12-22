import type { PgBoss } from "pg-boss";
import { morningOf, TIME_ZONE } from "@/lib/dates";
import { remindQuietDeals } from "../domain/customers";
import { escalate } from "../domain/deadlines";
import { wakeNeeds } from "../domain/needs";
import { expireInvitations } from "../domain/people";
import { openReports } from "../domain/reports";
import { alertRenewals, closeRefused, startSubscriptions } from "../domain/subscriptions";
import { closeForgotten } from "../domain/time";
import { checkBackups } from "./backups";

/** `today` is a Cairo day. Only `pnpm job` ever passes another one, to see what a later day will bring. */
type Job = {
  name: string;
  what: string;
  cron: string;
  run: (today?: string) => Promise<unknown>;
  quiet?: true;
  onlyOnTime?: true;
};

/** Times are Cairo time. Each job must be safe to run twice: nearly all of them also run whenever the worker starts. */
export const JOBS: Job[] = [
  { name: "invitations.expire", what: "الدعوات القديمة تنتهي", cron: "5 0 * * *", run: () => expireInvitations() },
  { name: "subscriptions.start", what: "الاشتراك يبدأ بعد 14 يوم", cron: "10 0 * * *", run: startSubscriptions },
  { name: "subscriptions.close", what: "اللي رفض التجديد يتقفل", cron: "20 0 * * *", run: closeRefused },
  { name: "reports.open", what: "تقارير الشهر اللي فات تتفتح", cron: "0 1 1-3 * *", run: openReports },
  { name: "needs.wake", what: "التذكيرات والمؤجّل يرجعوا", cron: "* * * * *", run: () => wakeNeeds(), quiet: true },
  { name: "shifts.close", what: "اللي نسي ينصرف", cron: "15 * * * *", run: () => closeForgotten(), quiet: true },
  {
    name: "deadlines.check",
    what: "اللي عدّى وقته يوصل للمدير",
    cron: "25 8-19 * * *",
    // On another day: at eleven, when everybody is there.
    run: (today) => escalate(today ? new Date(morningOf(today).getTime() + 2 * 3_600_000) : undefined),
    quiet: true,
  },
  { name: "deals.quiet", what: "صفقات محدش كلّم أصحابها", cron: "5 9 * * *", run: remindQuietDeals },
  { name: "renewals.alert", what: "تنبيهات 30 و15 و7 أيام", cron: "0 9 * * *", run: alertRenewals },
  // Not at the start: the first copy of a new server is still being made then.
  {
    name: "backups.check",
    what: "النسخ الاحتياطي لسه شغال",
    cron: "0 10 * * *",
    run: () => checkBackups(),
    onlyOnTime: true,
  },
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
    if (!job.onlyOnTime) await boss.send(job.name);
  }
  return JOBS.length;
}
