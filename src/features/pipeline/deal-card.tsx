"use client";
import { CircleX, Handshake, Pencil, Undo2 } from "lucide-react";
import { useState } from "react";
import { formatDay } from "@/lib/dates";
import { DEAL, type DealColumn } from "@/lib/labels";
import { formatPounds } from "@/lib/money";
import type { CustomerFile } from "@/server/domain/customer-file";
import type { DealChoices, paymentsOf } from "@/server/domain/sales";
import { Button, Chip, Fact, type Tone } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { startFollowUp } from "./actions";
import { type DealDialog, DealDialogs } from "./deal-dialogs";
import styles from "./pipeline.module.css";

const TONE: Record<DealColumn, Tone | undefined> = { new: "info", follow_up: "warn", won: "good", lost: "bad" };
type Payments = Awaited<ReturnType<typeof paymentsOf>>;

/** The deal in the customer file, with the same moves as its card on the board */
export function DealCard({
  file,
  choices,
  payments,
}: {
  file: CustomerFile;
  choices: DealChoices;
  payments: Payments;
}) {
  const { run, busy } = useRun();
  const [dialog, setDialog] = useState<DealDialog | null>(null);
  const { deal } = file;
  if (!deal) return null;
  const ask = (kind: DealDialog["kind"]) =>
    setDialog({ kind, subject: { id: file.id, name: file.name, branches: file.branches.length, deal } });
  const open = deal.column === "new" || deal.column === "follow_up";
  const correctable = deal.column === "won" && file.stage === "onboarding" && file.abilities.assign;
  return (
    <>
      <div className="between">
        <h2>الصفقة</h2>
        <Chip tone={TONE[deal.column]}>{DEAL[deal.column]}</Chip>
      </div>
      <Fact label="القيمة">{deal.value !== null ? `${formatPounds(deal.value)} ج.م` : "لسه ما اتحددتش"}</Fact>
      {deal.plan && <Fact label="الخطة">{deal.plan}</Fact>}
      {deal.paidOn && <Fact label="تاريخ الدفع">{formatDay(new Date(deal.paidOn), true)}</Fact>}
      {deal.column === "lost" && deal.lostNote && <Fact label="ليه خسرناها">{deal.lostNote}</Fact>}
      {payments.length > 1 && (
        <Fact label="الدفعات">
          {payments.map((p) => (
            <span key={p.id} className="between" style={{ fontSize: 12.5 }}>
              <span>{formatDay(new Date(p.dueOn), true)}</span>
              <span className="num">{formatPounds(p.amount)}</span>
            </span>
          ))}
        </Fact>
      )}
      {file.abilities.update && open && (
        <div className={styles.moves}>
          <Button primary icon={Handshake} onClick={() => ask("win")}>
            رابحة
          </Button>
          <Button icon={CircleX} onClick={() => ask("lose")}>
            خاسرة
          </Button>
          <Button icon={Pencil} onClick={() => ask("offer")}>
            الخطة والقيمة
          </Button>
        </div>
      )}
      {file.abilities.update && deal.column === "lost" && (
        <Button icon={Undo2} disabled={busy} onClick={() => run(() => startFollowUp(file.id))}>
          رجّعها للمتابعة
        </Button>
      )}
      {correctable && (
        <Button icon={Pencil} onClick={() => ask("correct")}>
          صحّح الصفقة
        </Button>
      )}
      <DealDialogs dialog={dialog} choices={choices} close={() => setDialog(null)} />
    </>
  );
}
