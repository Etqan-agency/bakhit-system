"use client";
import { CircleCheckBig, type LucideIcon, ShieldCheck, UserRound, UsersRound } from "lucide-react";
import { useState } from "react";
import { AssignDialog, type Assignee, type Assignment } from "@/features/customers/assign-dialog";
import { StageChip } from "@/features/customers/bits";
import { timeAgo } from "@/lib/dates";
import { ISSUE, type IssueType } from "@/lib/labels";
import { issues as countIssues } from "@/lib/plural";
import type { DeskIssue, HeldCustomer } from "@/server/domain/issues";
import { Block, Tabs } from "@/ui/interactive";
import { Chip, EmptyState } from "@/ui/primitives";
import { IssueChip, IssueSteps, issueNote } from "./issues";
import styles from "./operations.module.css";
import { useTab } from "./use-tab";
import { WorkDrawer } from "./work-drawer";

const TABS = ["unclaimed", "mine", "team", "solved", "customers"] as const;
type Tab = (typeof TABS)[number];
const LABEL: Record<Tab, string> = {
  unclaimed: "بلا أخصائي",
  mine: "مشكلاتي",
  team: "عند الأخصائيين",
  solved: "اتحلت الشهر ده",
  customers: "عملاء عندي",
};
const EMPTY: Record<Tab, { icon: LucideIcon; title: string; note: string }> = {
  unclaimed: { icon: ShieldCheck, title: "كل المشكلات مستلمة", note: "أي مشكلة جديدة هتوصل هنا." },
  mine: { icon: CircleCheckBig, title: "مفيش مشكلات معاك", note: "استلم مشكلة من «بلا أخصائي» وهتظهر هنا." },
  team: { icon: UsersRound, title: "مفيش مشكلات شغّالة", note: "اللي الأخصائيين شغّالين عليه بيظهر هنا." },
  solved: { icon: CircleCheckBig, title: "لسه مفيش مشكلات اتحلت الشهر ده", note: "كل مشكلة بتتحل بتتعد هنا." },
  customers: { icon: UserRound, title: "مفيش عملاء عندك دلوقتي", note: "العميل بيفضل معاك لحد آخر مشكلة تتحل." },
};

type Props = {
  tab?: string;
  unclaimed: DeskIssue[];
  mine: DeskIssue[];
  team: DeskIssue[];
  solved: DeskIssue[];
  customers: HeldCustomer[];
  people: Assignee[];
  /** a specialist, who has their own two tabs */
  claims: boolean;
};
export function IssuesDesk({ tab: asked, people, claims, ...lists }: Props) {
  // Whoever stands in for a specialist has them too. Solving the last issue does not take the open tab away.
  const theirs = lists.mine.length > 0 || lists.customers.length > 0;
  const [stoodIn, setStoodIn] = useState(theirs);
  if (theirs && !stoodIn) setStoodIn(true);
  const own = claims || stoodIn;
  const tabs = TABS.filter((t) => own || (t !== "mine" && t !== "customers"));
  const [tab, setTab] = useTab<Tab>(tabs, asked, "unclaimed");
  const [open, setOpen] = useState<string | null>(null);
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const grouped = tab === "unclaimed" || tab === "mine" || tab === "team";
  const list = tab === "customers" ? [] : lists[tab];
  const empty = EMPTY[tab];
  const steps = (i: DeskIssue) => (
    <IssueSteps
      issue={i}
      customerId={i.customer.id}
      may={i.may}
      claimable={claims}
      onHand={people.length ? () => setAssignment({ customers: [i.customer], slot: "technical" }) : undefined}
    />
  );
  return (
    <>
      <Block className={styles.bar}>
        <Tabs
          label="أقسام المشكلات"
          value={tab}
          onChange={setTab}
          options={tabs.map((t) => [t, LABEL[t], lists[t].length] as const)}
        />
      </Block>
      {!lists[tab].length && (
        <Block className="card pad">
          <EmptyState icon={empty.icon} title={empty.title}>
            {tab === "mine" && !claims ? "كل مشكلات زميلك اللي في إجازة اتحلت." : empty.note}
          </EmptyState>
        </Block>
      )}
      {grouped && list.length > 0 && (
        <Block className={`g3 ${styles.types}`}>
          {(Object.keys(ISSUE) as IssueType[]).map((type) => {
            const items = list.filter((i) => i.type === type);
            return (
              <section key={type} className="lane well" aria-label={ISSUE[type]}>
                <h2>
                  {ISSUE[type]}
                  <small className="num">{items.length}</small>
                </h2>
                {items.map((i) => (
                  <article key={i.id} className="task">
                    <strong>{i.title}</strong>
                    <button type="button" className={`link ${styles.name}`} onClick={() => setOpen(i.customer.id)}>
                      {i.customer.name}
                    </button>
                    <small>{issueNote(i)}</small>
                    <div className={styles.foot}>
                      <IssueChip issue={i} />
                      <span className={styles.actions}>{steps(i)}</span>
                    </div>
                  </article>
                ))}
                {!items.length && <small className={styles.none}>مفيش</small>}
              </section>
            );
          })}
        </Block>
      )}
      {tab === "solved" && list.length > 0 && (
        <Block className="card pad stack">
          {list.map((i) => (
            <div key={i.id} className={`stat-row wrap ${styles.issue}`}>
              <span className="duo">
                <strong>{i.title}</strong>
                <small>
                  {i.customer.name} · {ISSUE[i.type]} · {issueNote(i)}
                </small>
              </span>
              {steps(i)}
            </div>
          ))}
        </Block>
      )}
      {tab === "customers" && lists.customers.length > 0 && (
        <Block className="card pad stack">
          {lists.customers.map((c) => (
            <button key={c.id} type="button" className="stat-row" onClick={() => setOpen(c.id)}>
              <span className="duo">
                <strong>{c.name}</strong>
                <small suppressHydrationWarning>معاك {timeAgo(c.since)}</small>
              </span>
              <StageChip stage={c.stage} />
              <Chip tone="warn">{countIssues(c.open)}</Chip>
            </button>
          ))}
        </Block>
      )}
      <WorkDrawer id={open} close={() => setOpen(null)} version={lists.unclaimed} />
      <AssignDialog assignment={assignment} people={people} close={() => setAssignment(null)} />
    </>
  );
}
