"use client";
import {
  CircleCheckBig,
  FileText,
  Hand,
  Headset,
  Inbox,
  type LucideIcon,
  MessageCircle,
  Phone,
  RefreshCw,
  UserPlus,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { claim } from "@/features/customers/actions";
import { AssignDialog, type Assignee, type Assignment } from "@/features/customers/assign-dialog";
import { StageChip } from "@/features/customers/bits";
import desk from "@/features/operations/operations.module.css";
import { useTab } from "@/features/operations/use-tab";
import { formatDay, formatMonth } from "@/lib/dates";
import { daysSince, type Gap } from "@/lib/journey";
import { REPORT, type ReportStatus } from "@/lib/labels";
import { days } from "@/lib/plural";
import type { ReportRow } from "@/server/domain/reports";
import type { DealChoices } from "@/server/domain/sales";
import type { AccountRow, IncompleteRow } from "@/server/domain/subscriptions";
import { Block, Keys, Tabs } from "@/ui/interactive";
import { ActionsHead, Button, Chip, EmptyState } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import styles from "./accounts.module.css";
import { LeftChip, RenewalChip, RenewalSteps } from "./renewal";
import { ReportChip, ReportDialog, reportNote, reportStep } from "./reports";

const TABS = ["held", "renewals", "reports", "queue", "incomplete"] as const;
type Tab = (typeof TABS)[number];
const LABEL: Record<Tab, string> = {
  held: "عملائي",
  renewals: "التجديد",
  reports: "التقارير",
  queue: "بلا مدير حساب",
  incomplete: "بيانات ناقصة",
};
const EMPTY: Record<Tab, { icon: LucideIcon; title: string; note: string }> = {
  held: { icon: Headset, title: "لسه مفيش عملاء معاك", note: "استلم عميل من «بلا مدير حساب» وهيظهر هنا." },
  renewals: { icon: RefreshCw, title: "مفيش تجديدات قريبة", note: "أي اشتراك فاضل عليه 30 يوم أو أقل بيظهر هنا." },
  reports: { icon: FileText, title: "مفيش تقارير دلوقتي", note: "أول كل شهر بيتفتح تقرير لكل اشتراك شغّال." },
  queue: { icon: Inbox, title: "كل العملاء معاهم مدير حساب", note: "أي عميل يخلّص تجهيزه من غير مدير حساب بيوصل هنا." },
  incomplete: { icon: CircleCheckBig, title: "كل الملفات كاملة", note: "أي ملف ناقصه بيان بيظهر هنا." },
};

const URGENCY = {
  all: () => true,
  urgent: (r) => r.urgency === "urgent",
  soon: (r) => r.urgency === "soon",
} satisfies Record<string, (r: AccountRow) => boolean>;
const RENEWALS = {
  all: () => true,
  ended: (r) => r.expired,
  soon: (r) => !r.expired && r.urgency !== "calm",
  followed: (r) => r.renewal === "followed_up",
  refused: (r) => r.renewal === "refused",
} satisfies Record<string, (r: AccountRow) => boolean>;

/** The shortest way to the exact field that is missing */
const FIX: Record<Gap, string> = {
  phone: "?fix=phone",
  service: "#services",
  branch: "?tab=branches",
  receipt: "?tab=files",
};

type Props = {
  tab?: string;
  held: AccountRow[];
  queue: AccountRow[];
  renewals: AccountRow[];
  incomplete: IncompleteRow[];
  reports: ReportRow[];
  choices: DealChoices;
  people: Assignee[];
  claims: boolean;
  /** sees the whole department, so every row says whose it is */
  leads: boolean;
  /** may change what they see */
  works: boolean;
  except: boolean;
};
export function AccountsDesk({ tab: asked, choices, people, claims, leads, works, except, ...lists }: Props) {
  const router = useRouter();
  const { run, busy, toast } = useRun();
  const [tab, setTab] = useTab<Tab>(TABS, asked, "held");
  const [near, setNear] = useState<keyof typeof URGENCY>("all");
  const [state, setState] = useState<keyof typeof RENEWALS>("all");
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const empty = EMPTY[tab];
  const held = lists.held.filter(URGENCY[near]);
  const renewals = lists.renewals.filter(RENEWALS[state]);
  const count = <T,>(rows: T[], test: (r: T) => boolean) => rows.filter(test).length;
  const give = (r: AccountRow) => setAssignment({ customers: [r], slot: "account_manager" });

  return (
    <>
      <Block className={desk.bar}>
        <Tabs
          label="أقسام إدارة الحسابات"
          value={tab}
          onChange={setTab}
          options={TABS.map((t) => [t, t === "held" && leads ? "كل العملاء" : LABEL[t], lists[t].length] as const)}
        />
      </Block>
      {!lists[tab].length && (
        <Block className="card pad">
          <EmptyState icon={empty.icon} title={leads && tab === "held" ? "لسه مفيش عملاء" : empty.title}>
            {empty.note}
          </EmptyState>
        </Block>
      )}

      {tab === "held" && lists.held.length > 0 && (
        <>
          <Block className={styles.filter}>
            <Keys
              label="قرب نهاية الاشتراك"
              value={near}
              onChange={setNear}
              options={[
                ["all", "الكل", lists.held.length],
                ["urgent", "عاجل", count(lists.held, URGENCY.urgent)],
                ["soon", "قريب", count(lists.held, URGENCY.soon)],
              ]}
            />
          </Block>
          <Block className="card table-card">
            <table className="table">
              <thead>
                <tr>
                  <th>العميل</th>
                  <th>الاشتراك</th>
                  <th className="md">محتاج منك</th>
                  {leads && <th className="md">مدير الحساب</th>}
                  {people.length > 0 && <ActionsHead />}
                </tr>
              </thead>
              <tbody>
                {held.map((r) => (
                  <tr
                    key={r.id}
                    data-click
                    onClick={(e) => {
                      if (!(e.target as Element).closest("a, button")) {
                        router.push(`/customers/${r.id}?tab=subscription`);
                      }
                    }}
                  >
                    <td>
                      <Link href={`/customers/${r.id}${r.plan ? "?tab=subscription" : ""}`}>
                        <strong>{r.name}</strong>
                        <small>{r.plan ?? "من غير اشتراك"}</small>
                      </Link>
                    </td>
                    <td>
                      <LeftChip left={r.left} urgency={r.urgency} />
                      {r.endsOn && <small className="md">لحد {formatDay(new Date(r.endsOn), true)}</small>}
                    </td>
                    <td className="md">
                      <span className={styles.chips}>
                        {r.renewal !== "none" && <RenewalChip status={r.renewal} />}
                        {r.renewal === "none" && r.urgency !== "calm" && !r.ahead && <Chip>كلام التجديد</Chip>}
                        {r.reports > 0 && <Chip tone="info">تقرير يتراجع</Chip>}
                        {r.renewal === "none" && (r.urgency === "calm" || r.ahead) && !r.reports && (
                          <small>مفيش حاجة دلوقتي</small>
                        )}
                      </span>
                    </td>
                    {leads && <td className="md">{r.owner?.name}</td>}
                    {people.length > 0 && (
                      <td className="end">
                        <Button icon={UserPlus} onClick={() => give(r)}>
                          انقله
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {!held.length && <p className="empty">مفيش حد هنا. ده خبر حلو.</p>}
          </Block>
        </>
      )}

      {tab === "renewals" && lists.renewals.length > 0 && (
        <>
          <Block className={styles.filter}>
            <Keys
              label="حالة التجديد"
              value={state}
              onChange={setState}
              options={[
                ["all", "الكل", lists.renewals.length],
                ["ended", "منتهي", count(lists.renewals, RENEWALS.ended)],
                ["soon", "قارب", count(lists.renewals, RENEWALS.soon)],
                ["followed", "تمت المتابعة", count(lists.renewals, RENEWALS.followed)],
                ["refused", "رفض", count(lists.renewals, RENEWALS.refused)],
              ]}
            />
          </Block>
          <Block className="card pad stack">
            {renewals.map((r) => (
              <article key={r.id} className="stat-row wrap" aria-label={r.name}>
                <span className="duo">
                  <Link href={`/customers/${r.id}?tab=subscription`}>
                    <strong>{r.name}</strong>
                  </Link>
                  <small>
                    {[r.plan, leads && r.owner?.name, r.note].filter(Boolean).join(" · ")}
                    {r.note && r.noteAt && ` (${formatDay(r.noteAt)})`}
                  </small>
                </span>
                <span className={styles.chips}>
                  <LeftChip left={r.left} urgency={r.urgency} />
                  {r.renewal !== "none" && <RenewalChip status={r.renewal} />}
                </span>
                {r.contact?.phone && (
                  <span className="row">
                    <a className="btn icon" href={`tel:${r.contact.phone}`} aria-label={`اتصل بـ ${r.contact.name}`}>
                      <Phone size={15} />
                    </a>
                    <a
                      className="btn icon"
                      href={`https://wa.me/${r.contact.phone.slice(1)}`}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`واتساب ${r.contact.name}`}
                    >
                      <MessageCircle size={15} />
                    </a>
                  </span>
                )}
                {works && <RenewalSteps subject={r} choices={choices} except={except} />}
              </article>
            ))}
            {!renewals.length && <p className="empty">مفيش حد في الحالة دي.</p>}
          </Block>
        </>
      )}

      {tab === "reports" && lists.reports.length > 0 && <Road reports={lists.reports} />}

      {tab === "queue" && lists.queue.length > 0 && (
        <Block className="card pad stack">
          {lists.queue.map((r) => (
            <div key={r.id} className="stat-row wrap">
              <span className="duo">
                <Link href={`/customers/${r.id}`}>
                  <strong>{r.name}</strong>
                </Link>
                <small>
                  {[r.plan, daysSince(r.since) ? `في المرحلة من ${days(daysSince(r.since))}` : "وصل النهارده"]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </span>
              <LeftChip left={r.left} urgency={r.urgency} />
              {claims && (
                <Button
                  primary
                  icon={Hand}
                  disabled={busy}
                  onClick={() =>
                    run(
                      () => claim({ customerId: r.id, slot: "account_manager" }),
                      () => toast(`${r.name} بقى معاك`),
                    )
                  }
                >
                  استلام
                </Button>
              )}
              {people.length > 0 && (
                <Button icon={UserPlus} onClick={() => give(r)}>
                  توجيه
                </Button>
              )}
            </div>
          ))}
        </Block>
      )}

      {tab === "incomplete" && lists.incomplete.length > 0 && (
        <Block className="card pad stack">
          {lists.incomplete.map((r) => (
            <div key={r.id} className="stat-row wrap">
              <span className="duo">
                <Link href={`/customers/${r.id}`}>
                  <strong>{r.name}</strong>
                </Link>
                <small>ناقص: {r.gaps.map((g) => g.label).join("، ")}</small>
              </span>
              <StageChip stage={r.stage} />
              {r.gaps[0] && (
                <Link className="btn" href={`/customers/${r.id}${FIX[r.gaps[0].key]}`}>
                  أكمل
                </Link>
              )}
            </div>
          ))}
        </Block>
      )}
      <AssignDialog assignment={assignment} people={people} close={() => setAssignment(null)} />
    </>
  );
}

/** From empty to sent, a lane for each step */
function Road({ reports }: { reports: ReportRow[] }) {
  const [open, setOpen] = useState<ReportRow | null>(null);
  return (
    <Block className={`g4 ${styles.lanes}`}>
      {(Object.keys(REPORT) as ReportStatus[]).map((status) => {
        const items = reports.filter((r) => r.status === status);
        return (
          <section key={status} className="lane well" aria-label={REPORT[status]}>
            <h2>
              {REPORT[status]}
              <small className="num">{items.length}</small>
            </h2>
            {items.map((r) => (
              <button key={r.id} type="button" className={`task ${styles.card}`} onClick={() => setOpen(r)}>
                <strong>{r.customer.name}</strong>
                <small>{formatMonth(r.period)}</small>
                <small>{reportNote(r)}</small>
                <span className="between">
                  {r.returnNote && status === "not_started" ? <ReportChip report={r} /> : <span />}
                  <span className="link">{reportStep(r)}</span>
                </span>
              </button>
            ))}
            {!items.length && <small className={desk.none}>مفيش</small>}
          </section>
        );
      })}
      <ReportDialog report={open} close={() => setOpen(null)} />
    </Block>
  );
}
