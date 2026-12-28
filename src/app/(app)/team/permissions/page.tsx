import type { Metadata } from "next";
import { timeAgo } from "@/lib/dates";
import { describeEvent } from "@/lib/events";
import { LEVEL } from "@/lib/labels";
import { jobs, LEVELS, REACH, type Reach, reaches } from "@/lib/reach";
import { requirePage } from "@/server/auth/session";
import { audit } from "@/server/domain/team";
import { Block, Page, PageHead } from "@/ui/interactive";
import { Chip, EmptyState, type Tone } from "@/ui/primitives";

export const metadata: Metadata = { title: "الصلاحيات" };

const TONE: Record<Reach, Tone | undefined> = { all: "good", department: "info", own: "warn", none: undefined };

export default async function PermissionsPage() {
  const user = await requirePage("/team/permissions");
  const log = await audit(user);
  return (
    <Page>
      <PageHead title="الصلاحيات" note="كل مستوى يوصل لحد فين. تغيير مستوى حد بيتعمل من صفحة الموظفين" />
      <Block className="card table-card">
        <table className="table">
          <thead>
            <tr>
              <th>يقدر</th>
              {LEVELS.map((l) => (
                <th key={l}>{LEVEL[l]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {reaches().map(({ label, by }) => (
              <tr key={label}>
                <td>
                  <strong>{label}</strong>
                </td>
                {by.map((reach, i) => (
                  <td key={LEVELS[i]}>
                    {reach === "none" ? <small>{REACH.none}</small> : <Chip tone={TONE[reach]}>{REACH[reach]}</Chip>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Block>
      <div className="split">
        <Block className="card pad stack">
          <h2>آخر القرارات</h2>
          {log.map((e) => (
            <div key={e.id} className="stat-row">
              <span className="duo">
                <strong>{e.by ?? "السيستم"}</strong>
                <small>{describeEvent(e.type, e.data)}</small>
              </span>
              <small suppressHydrationWarning>{timeAgo(e.at)}</small>
            </div>
          ))}
          {!log.length && (
            <EmptyState title="مفيش قرارات لسه">أي تغيير في الموظفين أو الإعدادات هيتسجّل هنا.</EmptyState>
          )}
        </Block>
        <Block className="card pad stack">
          <h2>كل وظيفة بتضيف إيه</h2>
          {jobs().map(({ job, adds }) => (
            <div key={job} className="stat-row">
              <span className="duo">
                <strong>{job}</strong>
                <small>{adds.join(" · ") || "بيشوف شغله بس"}</small>
              </span>
            </div>
          ))}
        </Block>
      </div>
    </Page>
  );
}
