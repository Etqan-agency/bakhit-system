import {
  Activity,
  CalendarCheck,
  FileCheck,
  Handshake,
  History,
  type LucideIcon,
  PackageCheck,
  Phone,
  ShieldCheck,
  Wallet,
  Wrench,
} from "lucide-react";
import Image from "next/image";
import { NeedList } from "@/features/needs/needs";
import { formatWeekday, greeting, timeAgo } from "@/lib/dates";
import { describeEvent } from "@/lib/events";
import { STAGE, type Stage } from "@/lib/labels";
import type { Need } from "@/lib/needs";
import { things } from "@/lib/plural";
import type { Actor } from "@/lib/policy";
import { digest, MISSING, QUEUE } from "@/lib/work";
import type { Counter, Day } from "@/server/domain/day";
import type { Latest } from "@/server/domain/overview";
import type { Clock } from "@/server/domain/time";
import { Block, Page } from "@/ui/interactive";
import Link from "@/ui/link";
import { Metric } from "@/ui/metric";
import { Chip, EmptyState, Pit } from "@/ui/primitives";
import styles from "./board.module.css";
import { Morning, Now, WorkList } from "./day";

const COUNTER: Record<Counter, { icon: LucideIcon; label: string; note: string }> = {
  contacts: { icon: Phone, label: "تواصل مع العملاء", note: "الأسبوع ده" },
  won: { icon: Handshake, label: "صفقات اتكسبت", note: "الأسبوع ده" },
  onboarded: { icon: PackageCheck, label: "تجهيز اكتمل", note: "الأسبوع ده" },
  tasks: { icon: Wrench, label: "مهام خلصت", note: "الأسبوع ده" },
  issues: { icon: ShieldCheck, label: "مشكلات اتحلت", note: "الأسبوع ده" },
  collected: { icon: Wallet, label: "دفعات اتأكدت", note: "الأسبوع ده" },
  reports: { icon: FileCheck, label: "تقارير اتبعتت", note: "الأسبوع ده" },
  active: { icon: CalendarCheck, label: "اشتراكات شغالة", note: "دلوقتي" },
};

type Props = {
  user: Actor;
  day: Day;
  needs: Need[];
  week: { key: Counter; value: number }[];
  latest: Latest;
  stages: Partial<Record<Stage, number>>;
  summary: boolean;
  timer: Clock["timer"];
  /** a manager looking at it: nothing can be pressed, so nothing may hide behind a button */
  watching?: boolean;
};

/** "لوحتي". The same component shows an employee's board to their manager, so the two can never differ. */
export function Board({ user, day, needs, week, latest, stages, summary, timer, watching }: Props) {
  const { work, now, done } = day;
  const first = user.name.split(" ")[0] ?? user.name;
  const waiting = work.length + needs.length;
  const all = done + waiting;
  const start = work[0] ?? null;
  return (
    <Page>
      {summary && day.morning && (
        <Block>
          <Morning name={first} lines={digest(work, needs, day)} />
        </Block>
      )}
      <Block className="banner">
        {/* biome-ignore lint/performance/noImgElement: a decorative SVG gains nothing from the image optimiser */}
        <img className="burst" src="/spiral.svg" alt="" />
        <Image
          src="/banner-art.webp"
          alt=""
          width={420}
          height={420}
          priority
          sizes="260px"
          style={{ width: "auto" }}
        />
        <div className={styles.hello}>
          <h1>
            {greeting()} يا {first}
          </h1>
          <p>
            {formatWeekday(new Date())} ·{" "}
            {waiting
              ? `عندك ${things(waiting)} النهارده${start ? `، ابدأ بـ «${[start.title, start.customer?.name].filter(Boolean).join(" · ")}»` : ""}`
              : "مفيش حاجة مستنياك"}
          </p>
          {all > 0 && (
            <>
              <div
                className={styles.progress}
                role="progressbar"
                aria-label="إنجاز النهارده"
                aria-valuenow={done}
                aria-valuemin={0}
                aria-valuemax={all}
              >
                <i style={{ width: `${(done / all) * 100}%` }} />
              </div>
              <small>
                خلّصت <span className="num">{done}</span> من <span className="num">{all}</span> النهارده
              </small>
            </>
          )}
        </div>
      </Block>
      <div className="g3 metrics">
        {week.map(({ key, value }) => {
          const { icon, label, note } = COUNTER[key];
          return (
            <Block key={key}>
              <Metric icon={icon} label={label} value={value} note={note} />
            </Block>
          );
        })}
      </div>
      <div className="split">
        <div className={styles.column}>
          {now && (
            <Block>
              <Now work={now} at={work.indexOf(now) + 1} total={work.length} timer={timer} />
            </Block>
          )}
          <Block className="card pad stack">
            <h2>
              مهامي <small className="num">{work.length}</small>
            </h2>
            <WorkList work={work} later={day.later} all={watching} />
          </Block>
          {needs.length > 0 && (
            <Block className="card pad stack">
              <h2>
                يحتاجك <small className="num">{needs.length}</small>
              </h2>
              <NeedList needs={needs} all={watching} />
            </Block>
          )}
        </div>
        <div className={styles.column}>
          <Block className="card pad stack">
            <h2>{user.level === "employee" ? "عملائي في المسار" : user.level === "gm" ? "المسار" : "مسار القسم"}</h2>
            {(Object.keys(STAGE) as Stage[]).map((stage) => {
              const n = stages[stage];
              return (
                n && (
                  <Link key={stage} className="stat-row" href={`/customers?stage=${stage}`}>
                    <span className="duo">{STAGE[stage]}</span>
                    <b className="num">{n}</b>
                  </Link>
                )
              );
            })}
            {!Object.keys(stages).length && <small>مفيش عملاء عندك دلوقتي.</small>}
            {day.free.length > 0 && <h3>واقف مستني حد</h3>}
            {day.free.map((v) => (
              <Link key={v.slot} className="stat-row" href={QUEUE[v.slot]}>
                <span className="duo">{MISSING[v.slot]}</span>
                <Chip tone="warn">{v.customers.length}</Chip>
              </Link>
            ))}
          </Block>
          <Block className="card pad stack">
            <h2>آخر اللي حصل</h2>
            {latest.map((e) => (
              <div key={e.id} className="searchline">
                <Pit icon={History} />
                <span className="duo">
                  <strong>{e.customer}</strong>
                  <small suppressHydrationWarning>
                    {e.actor ?? "السيستم"} · {describeEvent(e.type, e.data)} · {timeAgo(e.at)}
                  </small>
                </span>
              </div>
            ))}
            {!latest.length && (
              <EmptyState icon={Activity} title="هادي لحد دلوقتي">
                أول ما يحصل حاجة على عملاءك هتظهر هنا.
              </EmptyState>
            )}
          </Block>
        </div>
      </div>
    </Page>
  );
}
