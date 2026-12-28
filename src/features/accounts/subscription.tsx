import { Lock } from "lucide-react";
import { addDays, formatDay } from "@/lib/dates";
import { START_AFTER_DAYS } from "@/lib/journey";
import { formatPounds } from "@/lib/money";
import type { CustomerFile } from "@/server/domain/customer-file";
import type { ReportRow } from "@/server/domain/reports";
import type { DealChoices } from "@/server/domain/sales";
import type { CustomerTerms } from "@/server/domain/subscriptions";
import { Chip, EmptyState, Fact } from "@/ui/primitives";
import styles from "./accounts.module.css";
import { LeftChip, RenewalChip, RenewalSteps } from "./renewal";
import { ReportLines } from "./reports";

const long = (day: string) => formatDay(new Date(day), true);
const range = (t: { startsOn: string | null; endsOn: string | null }) =>
  t.startsOn && t.endsOn ? `${long(t.startsOn)} لـ ${long(t.endsOn)}` : "لسه ما بدأش";

type Props = { file: CustomerFile; terms: CustomerTerms; reports: ReportRow[]; choices: DealChoices };
/** The subscription tab of the customer file: the live term, its reports, and everything before it */
export function Subscription({ file, terms: { terms, exceptions, handedOverAt }, reports, choices }: Props) {
  const [current, ...earlier] = terms;
  if (!current || !file.term) return null;
  const { term } = file;
  const later = file.daysLeft !== null && term.startsOn !== null && new Date(term.startsOn) > new Date();
  // Only a renewal is "ahead". A term that starts later for another reason had its dates moved, maybe by mistake.
  const ahead = later && earlier.length > 0;
  const steps = file.abilities.account && term.endsOn !== null && !ahead;
  const fix = ahead && file.abilities.except;
  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="stack">
        <div className={styles.bar}>
          <h2>الاشتراك</h2>
          {term.endsOn && <LeftChip left={file.daysLeft} urgency={file.urgency} />}
          {current.renewal !== "none" && <RenewalChip status={current.renewal} />}
          {ahead && <Chip tone="good">متجدد مقدمًا</Chip>}
          <span className={styles.gap} />
          {(steps || fix) && (
            <RenewalSteps
              only={fix ? "except" : undefined}
              subject={{ ...term, plan: current.plan, id: file.id, name: file.name }}
              choices={choices}
              except={file.abilities.except}
              gone={file.stage === "done"}
            />
          )}
        </div>
        {!term.startsOn && (
          <p>
            الاشتراك هيبدأ لوحده يوم {long(addDays(term.paidOn, START_AFTER_DAYS))}، بعد {START_AFTER_DAYS} يوم من
            الدفع، حتى لو التجهيز لسه ما خلصش.
          </p>
        )}
        {current.note && current.renewal !== "none" && (
          <p>
            {current.renewal === "refused" ? "سبب الرفض" : "آخر كلام"}: {current.note}
          </p>
        )}
        <div className={styles.facts}>
          <Fact label="الخطة">{current.plan}</Fact>
          <Fact label="القيمة">{formatPounds(current.value)} ج.م</Fact>
          <Fact label="تاريخ الدفع">{long(current.paidOn)}</Fact>
          <Fact label="تسليم التشغيل">{handedOverAt ? formatDay(handedOverAt, true) : "لسه في التجهيز"}</Fact>
          <Fact label="البداية">
            {current.startsOn ? (
              <span className="row">
                {long(current.startsOn)}
                <Lock size={13} aria-label="التاريخ مقفول" />
              </span>
            ) : (
              "تلقائي"
            )}
          </Fact>
          <Fact label="النهاية">{current.endsOn ? long(current.endsOn) : "بتتحسب مع البداية"}</Fact>
        </div>
      </div>

      <div className="stack">
        <h2>التقارير الشهرية</h2>
        {reports.length ? (
          <ReportLines reports={reports} />
        ) : (
          <EmptyState title="لسه مفيش تقارير">أول كل شهر بيتفتح تقرير عن الشهر اللي قبله.</EmptyState>
        )}
      </div>

      {(earlier.length > 0 || exceptions.length > 0) && (
        <div className="stack">
          <h2>السجل</h2>
          {exceptions.map((e) => (
            <div key={e.id} className="stat-row wrap">
              <span className="duo">
                <strong>استثناء إداري: {e.reason}</strong>
                <small>
                  {e.by} · {formatDay(e.at, true)}
                </small>
              </span>
              <Chip tone="warn">تغيير تاريخ</Chip>
            </div>
          ))}
          {earlier.map((t) => (
            <div key={t.id} className="stat-row wrap">
              <span className="duo">
                <strong>
                  {t.plan} · {formatPounds(t.value)} ج.م
                </strong>
                <small>{range(t)}</small>
              </span>
              <RenewalChip status={t.renewal} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
