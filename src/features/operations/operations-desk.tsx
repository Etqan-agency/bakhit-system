"use client";
import {
  ClipboardCheck,
  FileText,
  Hand,
  Inbox,
  ListPlus,
  type LucideIcon,
  UserPlus,
  UsersRound,
  Wrench,
} from "lucide-react";
import { useOptimistic, useState } from "react";
import { ReportLines } from "@/features/accounts/reports";
import { claim } from "@/features/customers/actions";
import { AssignDialog, type Assignee, type Assignment } from "@/features/customers/assign-dialog";
import { cairoDay, formatDay } from "@/lib/dates";
import { daysBetween, daysSince } from "@/lib/journey";
import { issues as countIssues, tasks as countTasks, days } from "@/lib/plural";
import type { MyTask, OperationsRow, TaskTarget } from "@/server/domain/operations";
import type { ReportRow } from "@/server/domain/reports";
import { Block, Tabs } from "@/ui/interactive";
import { Dialog } from "@/ui/overlays";
import { Button, Chip, EmptyState } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { finish } from "./actions";
import styles from "./operations.module.css";
import { TaskForm, TaskRow } from "./tasks";
import { useTab } from "./use-tab";
import { WorkDrawer } from "./work-drawer";

const TABS = ["mine", "tasks", "reports", "queue", "colleagues"] as const;
type Tab = (typeof TABS)[number];
const LABEL: Record<Tab, string> = {
  mine: "عملائي",
  tasks: "مهامي",
  reports: "تقارير أكتبها",
  queue: "بانتظار مسؤول",
  colleagues: "لدى زملائك",
};
const EMPTY: Record<Tab, { icon: LucideIcon; title: string; note: string }> = {
  mine: { icon: Wrench, title: "لسه مفيش عملاء معاك", note: "استلم عميل من «بانتظار مسؤول» وهيظهر هنا." },
  tasks: { icon: ClipboardCheck, title: "مفيش مهام مفتوحة عندك", note: "المهام بتيجي مع العملاء اللي معاك." },
  reports: { icon: FileText, title: "مفيش تقارير مستنياك", note: "أول كل شهر بيتفتح تقرير لكل اشتراك شغّال معاك." },
  queue: { icon: Inbox, title: "محدش مستني", note: "أي عميل يخلّص تجهيزه هيوصل هنا." },
  colleagues: { icon: UsersRound, title: "مفيش عملاء عند زمايلك", note: "هنا بتشوف مين ماسك إيه، للاطلاع بس." },
};

type Props = {
  tab?: string;
  mine: OperationsRow[];
  queue: OperationsRow[];
  colleagues: OperationsRow[];
  targets: TaskTarget[];
  tasks: MyTask[];
  /** the monthly reports operations still has to write */
  reports: ReportRow[];
  templates: { id: string; name: string }[];
  /** empty for anyone who may not hand customers out */
  people: Assignee[];
  claims: boolean;
};
export function OperationsDesk({ tab: asked, tasks, reports, targets, templates, people, claims, ...lists }: Props) {
  const { run, busy, toast } = useRun();
  const [tab, setTab] = useTab<Tab>(TABS, asked, claims ? "mine" : "queue");
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [gone, hide] = useOptimistic<string[], string>([], (ids, id) => [...ids, id]);
  const left = tasks.map((t) => (gone.includes(t.id) ? { ...t, doneAt: new Date() } : t));
  const today = cairoDay();
  const groups = (
    [
      ["متأخرة", (t) => t.dueOn !== null && t.dueOn < today],
      ["النهارده", (t) => t.dueOn === today],
      ["الجاية", (t) => t.dueOn !== null && t.dueOn > today],
      ["من غير موعد", (t) => t.dueOn === null],
    ] as [string, (t: MyTask) => boolean][]
  )
    .map(([title, belongs]) => ({ title, items: left.filter(belongs) }))
    .filter((g) => g.items.length);
  const rows = tab === "tasks" || tab === "reports" ? [] : lists[tab];
  const size = (t: Tab) => (t === "tasks" ? tasks : t === "reports" ? reports : lists[t]).length;
  const empty = EMPTY[tab];

  return (
    <>
      <Block className={styles.bar}>
        <Tabs
          label="أقسام التشغيل"
          value={tab}
          onChange={setTab}
          options={TABS.map((t) => [t, LABEL[t], size(t)] as const)}
        />
        {targets.length > 0 && (
          <Button primary icon={ListPlus} onClick={() => setAdding(true)}>
            مهمة جديدة
          </Button>
        )}
      </Block>
      {tab === "tasks" && groups.length > 0 && (
        <Block className="card pad stack">
          {groups.map((g) => (
            <section key={g.title} className={styles.group}>
              <h2>
                {g.title} <small className="num">{g.items.length}</small>
              </h2>
              <ul className={`ticks ${styles.tasks}`}>
                {g.items.map((t) => (
                  <TaskRow
                    key={t.id}
                    customerId={t.customer.id}
                    task={t}
                    about={
                      <button type="button" className="link" onClick={() => setOpen(t.customer.id)}>
                        {t.customer.name}
                      </button>
                    }
                    editable
                    busy={busy}
                    onToggle={() =>
                      run(
                        () => {
                          hide(t.id);
                          return finish({ customerId: t.customer.id, id: t.id, done: true });
                        },
                        () => toast(`خلصت: ${t.title}`),
                      )
                    }
                  />
                ))}
              </ul>
            </section>
          ))}
        </Block>
      )}
      {rows.length > 0 && (
        <Block className="card table-card">
          <table className="table">
            <thead>
              <tr>
                <th>العميل</th>
                <th className="md">الاشتراك</th>
                <th>الشغل</th>
                {tab !== "mine" && <th>{tab === "queue" ? "مستني من" : "المسؤول"}</th>}
                {(tab === "queue" || people.length > 0) && <th aria-label="إجراءات" />}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.id}
                  data-click={r.readable || undefined}
                  onClick={(e) => {
                    if (r.readable && !(e.target as Element).closest("button")) setOpen(r.id);
                  }}
                >
                  <td>
                    {r.readable ? (
                      <button type="button" className={styles.name} onClick={() => setOpen(r.id)}>
                        <strong>{r.name}</strong>
                        <small>{r.services.join("، ") || "من غير خدمة"}</small>
                      </button>
                    ) : (
                      <>
                        <strong>{r.name}</strong>
                        <small>{r.services.join("، ") || "من غير خدمة"}</small>
                      </>
                    )}
                    {r.expired && <Chip tone="bad">محتاج تجديد</Chip>}
                  </td>
                  <td className="md">
                    <Term row={r} />
                  </td>
                  <td>
                    <span className={styles.load}>
                      {r.late > 0 && <Chip tone="bad">متأخر {countTasks(r.late)}</Chip>}
                      {r.open > r.late && <Chip>{countTasks(r.open - r.late)}</Chip>}
                      {r.issues > 0 && <Chip tone="warn">{countIssues(r.issues)}</Chip>}
                      {!r.open && !r.issues && <small>مفيش حاجة مفتوحة</small>}
                    </span>
                  </td>
                  {tab === "queue" && <td>{daysSince(r.since) ? days(daysSince(r.since)) : "النهارده"}</td>}
                  {tab === "colleagues" && <td>{r.owner?.name}</td>}
                  {(tab === "queue" || people.length > 0) && (
                    <td className="end">
                      <span className={styles.actions}>
                        {tab === "queue" && claims && !r.expired && (
                          <Button
                            primary
                            icon={Hand}
                            disabled={busy}
                            onClick={() =>
                              run(
                                () => claim({ customerId: r.id, slot: "operations" }),
                                () => toast(`${r.name} بقى معاك`),
                              )
                            }
                          >
                            استلام
                          </Button>
                        )}
                        {people.length > 0 && r.readable && !(tab === "queue" && r.expired) && (
                          <Button icon={UserPlus} onClick={() => setAssignment({ customers: [r], slot: "operations" })}>
                            {r.owner ? "انقله" : "توجيه"}
                          </Button>
                        )}
                      </span>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </Block>
      )}
      {tab === "reports" && reports.length > 0 && (
        <Block className="card pad stack">
          <ReportLines reports={reports} named />
        </Block>
      )}
      {!size(tab) && (
        <Block className="card pad">
          <EmptyState icon={empty.icon} title={empty.title}>
            {empty.note}
          </EmptyState>
        </Block>
      )}
      <WorkDrawer id={open} close={() => setOpen(null)} version={lists.mine} />
      <AssignDialog assignment={assignment} people={people} close={() => setAssignment(null)} />
      <Dialog
        open={adding}
        onOpenChange={setAdding}
        icon={ListPlus}
        width={440}
        title="مهمة جديدة"
        footer={
          <Button type="submit" form="new-task" primary disabled={busy}>
            ضيف المهمة
          </Button>
        }
      >
        <div className="body">
          <TaskForm id="new-task" targets={targets} templates={templates} onAdded={() => setAdding(false)} />
        </div>
      </Dialog>
    </>
  );
}

function Term({ row }: { row: OperationsRow }) {
  if (row.stage === "one_time") return <small>خدمة لمرة واحدة</small>;
  if (!row.endsOn) return <small>لسه ما بدأش</small>;
  const left = daysBetween(cairoDay(), row.endsOn);
  if (row.expired) return <Chip tone="bad">خلص من {days(-left)}</Chip>;
  return <Chip tone={row.urgency !== "calm" ? "warn" : "good"}>لحد {formatDay(new Date(row.endsOn))}</Chip>;
}
