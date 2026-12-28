"use client";
import { FolderOpen, Hand, ListChecks, PackageCheck, Undo2, UserPlus, UserRoundSearch } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useOptimistic, useRef, useState } from "react";
import { claim } from "@/features/customers/actions";
import { AssignDialog, type Assignee, type Assignment } from "@/features/customers/assign-dialog";
import { Reach } from "@/features/customers/bits";
import { timeAgo } from "@/lib/dates";
import { ONBOARDING, type OnboardingColumn } from "@/lib/labels";
import { branches, requirements as countRequirements } from "@/lib/plural";
import type { CustomerFile } from "@/server/domain/customer-file";
import type { OnboardingCard, Requirement } from "@/server/domain/onboarding";
import { Board } from "@/ui/board";
import { Block } from "@/ui/interactive";
import Link from "@/ui/link";
import { Menu, type MenuItem } from "@/ui/menu";
import { Drawer } from "@/ui/overlays";
import { Avatar, Button, Chip, EmptyState, Skeleton } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { complete, openChecklist, resume } from "./actions";
import { Checklist, WaitDialog } from "./checklist";
import { completed } from "./completed";
import styles from "./pipeline.module.css";

const COLUMNS = Object.keys(ONBOARDING) as OnboardingColumn[];
const EMPTY: Record<OnboardingColumn, string> = {
  awaiting_pickup: "مفيش حد مستني استلام",
  in_progress: "مفيش عملاء بيتجهّزوا دلوقتي",
  awaiting_customer: "مش مستنيين حاجة من حد",
  complete: "لسه محدش خلّص تجهيزه",
};

type Props = { cards: OnboardingCard[]; people: Assignee[]; all: boolean };
export function OnboardingBoard({ cards, people, all }: Props) {
  const router = useRouter();
  const { run, toast } = useRun();
  const [shown, move] = useOptimistic(cards, (list, to: { id: string; column: OnboardingColumn }) =>
    // Somebody is already taking it, so a second click finds no button to take it with.
    list.map((c) => (c.id === to.id ? { ...c, column: to.column, waitingFor: null, claimable: false } : c)),
  );
  const [open, setOpen] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<OnboardingCard | null>(null);
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const leads = people.length > 0;
  const hand = (card: OnboardingCard) => setAssignment({ customers: [card], slot: "onboarding" });

  const targets = (c: OnboardingCard): OnboardingColumn[] => {
    if (c.column === "awaiting_pickup") return c.claimable || (leads && c.manage) ? ["in_progress"] : [];
    if (!c.manage || c.column === "complete") return [];
    return c.column === "in_progress" ? ["awaiting_customer", "complete"] : ["in_progress", "complete"];
  };
  const take = (card: OnboardingCard) =>
    run(
      () => {
        move({ id: card.id, column: "in_progress" });
        return claim({ customerId: card.id, slot: "onboarding" });
      },
      () => toast(`${card.name} بقى معاك`),
    );
  const send = (card: OnboardingCard, to: OnboardingColumn) => {
    if (to === "awaiting_customer") return setWaiting(card);
    if (to === "complete") {
      // The answer is already on the card, so it does not travel there and back. The server checks it again.
      if (card.missing) {
        toast(`مينفعش يكتمل: لسه ناقص ${countRequirements(card.missing)}`, { bad: true });
        return setOpen(card.id);
      }
      return run(
        () => {
          move({ id: card.id, column: "complete" });
          return complete(card.id);
        },
        (stage) => toast(completed(stage)),
      );
    }
    if (card.column === "awaiting_pickup") return card.claimable ? take(card) : hand(card);
    run(() => {
      move({ id: card.id, column: "in_progress" });
      return resume(card.id);
    });
  };
  const menu = (card: OnboardingCard): MenuItem[] => {
    const items: MenuItem[] = [{ label: "المتطلبات", icon: ListChecks, onSelect: () => setOpen(card.id) }];
    const to = targets(card);
    if (to.includes("awaiting_customer")) {
      items.push({ label: "مستنيين العميل", icon: UserRoundSearch, onSelect: () => send(card, "awaiting_customer") });
    }
    if (card.column === "awaiting_customer" && to.length) {
      items.push({ label: "رجّعه للتجهيز", icon: Undo2, onSelect: () => send(card, "in_progress") });
    }
    if (to.includes("complete")) {
      items.push({ label: "التجهيز اكتمل", icon: PackageCheck, onSelect: () => send(card, "complete") });
    }
    if (leads && card.column !== "complete") {
      items.push({ label: card.owner ? "غيّر المسؤول" : "وجّهه لحد", icon: UserPlus, onSelect: () => hand(card) });
    }
    return items;
  };

  return (
    <>
      <Block className={styles.tools}>
        <Button
          aria-pressed={all}
          onClick={() => router.replace(`/pipeline/onboarding${all ? "" : "?closed=all"}`, { scroll: false })}
        >
          كل اللي اكتمل
        </Button>
        {!all && <small>اللي اكتمل من أكتر من 30 يوم مستخبي</small>}
      </Block>
      <Board
        lanes={COLUMNS.map((key) => ({ key, title: ONBOARDING[key], empty: EMPTY[key] }))}
        items={shown}
        laneOf={(c) => c.column}
        targets={targets}
        onMove={send}
        onOpen={(c) => setOpen(c.id)}
        render={(card) => (
          <Task
            card={card}
            menu={menu(card)}
            onOpen={() => setOpen(card.id)}
            onTake={card.claimable ? () => take(card) : undefined}
            onHand={leads ? () => hand(card) : undefined}
          />
        )}
      />
      <ChecklistDrawer id={open} close={() => setOpen(null)} version={cards} />
      <WaitDialog customer={waiting} close={() => setWaiting(null)} />
      <AssignDialog assignment={assignment} people={people} close={() => setAssignment(null)} />
    </>
  );
}

type TaskProps = {
  card: OnboardingCard;
  menu: MenuItem[];
  onOpen: () => void;
  onTake?: () => void;
  onHand?: () => void;
};
function Task({ card, menu, onOpen, onTake, onHand }: TaskProps) {
  const done = card.column === "complete";
  return (
    <>
      <div className={styles.top}>
        <button type="button" className={styles.name} onClick={onOpen}>
          {card.name}
        </button>
        <Menu label={`خطوات ${card.name}`} items={menu} />
      </div>
      <small>{[card.plan, branches(card.branches)].filter(Boolean).join(" · ")}</small>
      <div className={styles.chips}>
        {card.missing ? (
          <Chip tone={done ? "bad" : "warn"}>ناقص {countRequirements(card.missing)}</Chip>
        ) : (
          <Chip tone="good">كل المتطلبات وصلت</Chip>
        )}
      </div>
      {card.waitingFor && <small className={styles.line}>مستنيين: {card.waitingFor}</small>}
      <div className="between">
        {card.owner ? (
          <span className={styles.owner}>
            <Avatar name={card.owner.name} />
            <small>{card.owner.name}</small>
          </span>
        ) : (
          <small className={styles.warning}>بلا مسؤول</small>
        )}
        {!card.owner && onTake ? (
          <Button primary icon={Hand} onClick={onTake}>
            استلام
          </Button>
        ) : !card.owner && onHand && !done ? (
          <Button primary icon={UserPlus} onClick={onHand}>
            توجيه
          </Button>
        ) : (
          <small suppressHydrationWarning>{timeAgo(card.completedAt ?? card.since)}</small>
        )}
      </div>
    </>
  );
}

type Loaded = { id: string; view: { file: CustomerFile; requirements: Requirement[] } | null };
function ChecklistDrawer({ id, close, version }: { id: string | null; close: () => void; version: unknown }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const wanted = useRef<string | null>(null);
  const load = useCallback(async (next: string) => {
    wanted.current = next;
    const result = await openChecklist(next).catch(() => null);
    if (wanted.current === next) setLoaded({ id: next, view: result?.ok ? result.data : null });
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is the signal to load again
  useEffect(() => {
    if (id) load(id);
  }, [id, load, version]);
  // Kept while the drawer slides out, when `id` is already null.
  const current = loaded && (id === null || loaded.id === id) ? loaded : null;
  const view = current?.view;
  return (
    <Drawer
      open={id !== null}
      onOpenChange={close}
      title={view?.file.name ?? "التجهيز"}
      note={view?.file.deal?.plan ?? undefined}
      footer={
        <Link className="btn primary" href={`/customers/${id}?tab=onboarding`}>
          <FolderOpen size={15} />
          الملف الكامل
        </Link>
      }
    >
      {view ? (
        <div className="stack" style={{ gap: 16 }}>
          {view.file.primary && <Reach contact={view.file.primary} />}
          <Checklist file={view.file} requirements={view.requirements} onCompleted={close} />
        </div>
      ) : current ? (
        <EmptyState title="الملف ما فتحش">ممكن يكون زميلك استلمه. اقفل وحدّث الصفحة.</EmptyState>
      ) : (
        <div className="stack" aria-busy>
          <Skeleton height={40} />
          <Skeleton height={220} />
        </div>
      )}
    </Drawer>
  );
}
