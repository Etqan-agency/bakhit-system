"use client";
import { Check, CircleX, Handshake, MessageSquare, Pencil, Undo2, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { AssignDialog, type Assignee, type Assignment } from "@/features/customers/assign-dialog";
import { QuickView } from "@/features/customers/quick-view";
import { timeAgo } from "@/lib/dates";
import { daysSince, isDue } from "@/lib/journey";
import { ACTIVITY, DEAL, type DealColumn } from "@/lib/labels";
import { formatPounds } from "@/lib/money";
import { days } from "@/lib/plural";
import type { DealChoices, SalesCard } from "@/server/domain/sales";
import { Board } from "@/ui/board";
import { Block } from "@/ui/interactive";
import { Menu, type MenuItem } from "@/ui/menu";
import { Avatar, Button, Chip, IconButton, Select } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { startFollowUp } from "./actions";
import { type DealDialog, DealDialogs } from "./deal-dialogs";
import styles from "./pipeline.module.css";

const COLUMNS = Object.keys(DEAL) as DealColumn[];
const NEXT: Record<DealColumn, DealColumn[]> = {
  new: ["follow_up", "won", "lost"],
  follow_up: ["won", "lost"],
  lost: ["follow_up"],
  won: [],
};
const EMPTY: Record<DealColumn, string> = {
  new: "مفيش عملاء جداد مستنيين",
  follow_up: "مفيش صفقات شغّالة دلوقتي",
  won: "لسه مفيش صفقات رابحة",
  lost: "مفيش صفقات خاسرة",
};

type Props = {
  cards: SalesCard[];
  choices: DealChoices;
  people: Assignee[];
  owners: { id: string; name: string }[];
  owner?: string;
  all: boolean;
  /** false for someone who only watches the department */
  editable: boolean;
  /** BR-14, from the settings */
  followUpAfter: number;
};
export function SalesBoard({ cards, choices, people, owners, editable, followUpAfter, ...served }: Props) {
  const router = useRouter();
  const [{ owner, all }, setFilter] = useOptimistic<{ owner?: string; all: boolean }>(served);
  const [, load] = useTransition();
  const { run } = useRun();
  const [shown, move] = useOptimistic(cards, (list, to: { id: string; column: DealColumn }) =>
    list.map((c) => (c.id === to.id ? { ...c, deal: { ...c.deal, column: to.column } } : c)),
  );
  const [open, setOpen] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DealDialog | null>(null);
  const [assignment, setAssignment] = useState<Assignment | null>(null);

  const visit = (next: { owner?: string; all: boolean }) => {
    const params = new URLSearchParams();
    if (next.owner) params.set("owner", next.owner);
    if (next.all) params.set("closed", "all");
    load(() => {
      setFilter(next);
      router.replace(`/pipeline/sales${params.size ? `?${params}` : ""}`, { scroll: false });
    });
  };
  const send = (card: SalesCard, to: DealColumn) => {
    if (to === "won" || to === "lost") return setDialog({ kind: to === "won" ? "win" : "lose", subject: card });
    run(() => {
      move({ id: card.id, column: to });
      return startFollowUp(card.id);
    });
  };
  const menu = (card: SalesCard): MenuItem[] => {
    const { column } = card.deal;
    const items: MenuItem[] = [];
    if (column === "new") items.push({ label: "بدأنا المتابعة", icon: Check, onSelect: () => send(card, "follow_up") });
    if (column === "lost")
      items.push({ label: "رجّعها للمتابعة", icon: Undo2, onSelect: () => send(card, "follow_up") });
    if (column === "new" || column === "follow_up") {
      items.push(
        { label: "صفقة رابحة", icon: Handshake, onSelect: () => send(card, "won") },
        { label: "صفقة خاسرة", icon: CircleX, onSelect: () => send(card, "lost") },
        { label: "الخطة والقيمة", icon: Pencil, onSelect: () => setDialog({ kind: "offer", subject: card }) },
      );
      if (people.length) {
        const label = card.owner ? "غيّر المندوب" : "وجّهه لمندوب";
        items.push({ label, icon: UserPlus, onSelect: () => setAssignment({ customers: [card], slot: "sales" }) });
      }
    }
    return items;
  };
  const sum = (column: DealColumn) =>
    shown.reduce((total, c) => total + (c.deal.column === column ? (c.deal.value ?? 0) : 0), 0);
  const beside = shown.filter((c) => c.deal.column === shown.find((s) => s.id === open)?.deal.column);

  return (
    <>
      <Block className={styles.tools}>
        {owners.length > 0 && (
          <Select
            label="المندوب"
            value={owner ?? ""}
            onChange={(e) => visit({ owner: e.target.value || undefined, all })}
            options={[["", "كل المندوبين"], ...owners.map((p) => [p.id, p.name] as const)]}
          />
        )}
        <Button aria-pressed={all} onClick={() => visit({ owner, all: !all })}>
          كل الصفقات المقفولة
        </Button>
        {!all && <small>المقفول من أكتر من 30 يوم مستخبي</small>}
      </Block>
      <Board
        lanes={COLUMNS.map((key) => ({
          key,
          title: DEAL[key],
          empty: EMPTY[key],
          note: key !== "new" && sum(key) > 0 && (
            <>
              <span className="num">{formatPounds(sum(key))}</span> ج.م
            </>
          ),
        }))}
        items={shown}
        laneOf={(c) => c.deal.column}
        targets={(c) => (editable ? NEXT[c.deal.column] : [])}
        onMove={send}
        onOpen={(c) => setOpen(c.id)}
        render={(card) => (
          <Deal
            card={card}
            followUpAfter={followUpAfter}
            menu={editable ? menu(card) : []}
            onOpen={() => setOpen(card.id)}
            onAssign={people.length > 0 ? () => setAssignment({ customers: [card], slot: "sales" }) : undefined}
          />
        )}
      />
      <QuickView ids={beside.map((c) => c.id)} id={open} show={setOpen} version={cards} />
      <DealDialogs dialog={dialog} choices={choices} close={() => setDialog(null)} />
      <AssignDialog assignment={assignment} people={people} close={() => setAssignment(null)} />
    </>
  );
}

type DealProps = {
  card: SalesCard;
  followUpAfter: number;
  menu: MenuItem[];
  onOpen: () => void;
  onAssign?: () => void;
};
function Deal({ card, followUpAfter, menu, onOpen, onAssign }: DealProps) {
  const { deal, owner, latest } = card;
  const talked = deal.lastContactAt;
  const closed = deal.column === "won" || deal.column === "lost";
  return (
    <>
      <div className={styles.top}>
        <button type="button" className={styles.name} onClick={onOpen}>
          {card.name}
        </button>
        <Menu label={`خطوات ${card.name}`} items={menu} />
      </div>
      <small>{[...card.services, deal.plan].filter(Boolean).join(" · ") || "الخدمة لسه ما اتحددتش"}</small>
      {deal.value !== null && (
        <span className={styles.value}>
          <span className="num">{formatPounds(deal.value)}</span> ج.م
        </span>
      )}
      <div className={styles.chips}>
        {isDue(deal, undefined, followUpAfter) && <Chip tone="bad">تحتاج متابعة</Chip>}
        {deal.column === "lost" && deal.lostReason && <Chip>{deal.lostReason}</Chip>}
        {card.source === "website" && <Chip tone="info">من الموقع</Chip>}
      </div>
      {!closed && latest?.type && (
        <small className={styles.line}>
          {ACTIVITY[latest.type]}
          {latest.body && `: ${latest.body}`}
        </small>
      )}
      <div className="between">
        {owner ? (
          <span className={styles.owner}>
            <Avatar name={owner.name} />
            <small>{owner.name}</small>
          </span>
        ) : (
          <small className={styles.warning}>
            {daysSince(deal.createdAt) > 0 ? `مستني مندوب من ${days(daysSince(deal.createdAt))}` : "مستني مندوب"}
          </small>
        )}
        {!owner && onAssign ? (
          <Button primary icon={UserPlus} onClick={onAssign}>
            توجيه
          </Button>
        ) : closed ? (
          <small suppressHydrationWarning>{deal.closedAt && timeAgo(deal.closedAt)}</small>
        ) : talked ? (
          <small suppressHydrationWarning>{timeAgo(talked)}</small>
        ) : (
          menu.length > 0 && <IconButton icon={MessageSquare} label={`سجّل تواصل مع ${card.name}`} onClick={onOpen} />
        )}
      </div>
    </>
  );
}
