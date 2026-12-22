"use client";
import { CircleCheckBig, Hand, Play, Plus, RotateCcw, ShieldCheck, TriangleAlert, UserPlus } from "lucide-react";
import { useState } from "react";
import { timeAgo } from "@/lib/dates";
import { ISSUE, ISSUE_STATUS, type IssueStatus, type IssueType, WORKING } from "@/lib/labels";
import { issues as countIssues } from "@/lib/plural";
import type { CustomerFile } from "@/server/domain/customer-file";
import type { CustomerIssue } from "@/server/domain/issues";
import { Dialog } from "@/ui/overlays";
import { Button, Chip, EmptyState, Field, Input, Select, type Tone } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { raise, reopen, solve, start, take } from "./actions";
import styles from "./operations.module.css";

const TONE: Record<IssueStatus, Tone | undefined> = { open: "warn", in_progress: "info", solved: "good" };
export const IssueChip = ({ issue }: { issue: CustomerIssue }) => (
  <Chip tone={issue.status === "open" && !issue.specialist ? "bad" : TONE[issue.status]}>
    {issue.status === "open" && !issue.specialist ? "بلا أخصائي" : ISSUE_STATUS[issue.status]}
  </Chip>
);
export const issueNote = (issue: CustomerIssue) =>
  [
    issue.specialist?.name,
    issue.solvedAt ? `اتحلت ${timeAgo(issue.solvedAt)}` : `اترفعت ${timeAgo(issue.createdAt)}`,
    issue.reopened > 0 && "رجعت بعد ما اتحلت",
  ]
    .filter(Boolean)
    .join(" · ");

type StepsProps = {
  issue: CustomerIssue;
  customerId: string;
  may: { solve: boolean; reopen: boolean };
  claimable: boolean;
  /** opens the assign dialog, for a manager */
  onHand?: () => void;
};
/** What can happen to an issue next */
export function IssueSteps({ issue, customerId, may, claimable, onHand }: StepsProps) {
  const { run, busy, toast } = useRun();
  const ref = { customerId, id: issue.id };
  if (issue.status === "solved") {
    return may.reopen ? (
      <Button
        icon={RotateCcw}
        disabled={busy}
        onClick={() =>
          run(
            () => reopen(ref),
            () => toast("المشكلة اتفتحت تاني"),
          )
        }
      >
        رجعت تاني
      </Button>
    ) : null;
  }
  if (!issue.specialist) {
    return (
      <>
        {claimable && (
          <Button
            primary
            icon={Hand}
            disabled={busy}
            onClick={() =>
              run(
                () => take(ref),
                () => toast("بقت معاك"),
              )
            }
          >
            استلام
          </Button>
        )}
        {onHand && (
          <Button icon={UserPlus} onClick={onHand}>
            توجيه
          </Button>
        )}
      </>
    );
  }
  if (!may.solve) return null;
  return (
    <>
      {issue.status === "open" && (
        <Button icon={Play} disabled={busy} onClick={() => run(() => start(ref))}>
          ابدأ
        </Button>
      )}
      <Button
        primary
        icon={CircleCheckBig}
        disabled={busy}
        onClick={() =>
          run(
            () => solve(ref),
            (left) =>
              toast(left ? `اتحلت. لسه فاضل ${countIssues(left)} للعميل ده` : "اتحلت، ودي كانت آخر مشكلة عند العميل"),
          )
        }
      >
        اتحلت
      </Button>
    </>
  );
}

type Props = { file: CustomerFile; issues: CustomerIssue[]; specialists: { id: string; name: string }[] };
export function Issues({ file, issues, specialists }: Props) {
  const [raising, setRaising] = useState(false);
  const technical = file.slots.find((s) => s.slot === "technical");
  const working = WORKING.includes(file.stage);
  return (
    <div className="stack">
      <div className="between">
        <h2>المشكلات التقنية</h2>
        {working && file.abilities.request && !file.expired && (
          <Button icon={Plus} onClick={() => setRaising(true)}>
            ارفع مشكلة
          </Button>
        )}
      </div>
      {issues.map((i) => (
        <div key={i.id} className={`stat-row wrap ${styles.issue}`}>
          <span className="duo">
            <strong>{i.title}</strong>
            <small>
              {ISSUE[i.type]} · {issueNote(i)}
            </small>
          </span>
          <IssueChip issue={i} />
          {working && (
            <IssueSteps
              issue={i}
              customerId={file.id}
              may={{ solve: file.abilities.solve, reopen: file.abilities.request }}
              claimable={technical?.claimable ?? false}
            />
          )}
        </div>
      ))}
      {!issues.length && (
        <EmptyState icon={ShieldCheck} title="مفيش مشكلات تقنية">
          لو الحساب اتعلّق أو التوثيق وقف، ارفعها هنا وأخصائي هيستلمها.
        </EmptyState>
      )}
      <RaiseDialog
        open={raising}
        close={() => setRaising(false)}
        file={file}
        holder={technical?.owner?.name}
        specialists={specialists}
      />
    </div>
  );
}

type RaiseProps = {
  open: boolean;
  close: () => void;
  file: CustomerFile;
  /** already working on this customer, so it goes there */
  holder?: string;
  specialists: { id: string; name: string }[];
};
function RaiseDialog({ open, close, file, holder, specialists }: RaiseProps) {
  const { run, busy, toast } = useRun();
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      icon={TriangleAlert}
      width={440}
      title="مشكلة تقنية جديدة"
      note={file.name}
      footer={
        <>
          <Button onClick={close}>إلغاء</Button>
          <span className="gap" />
          <Button type="submit" form="raise" primary disabled={busy}>
            ارفعها
          </Button>
        </>
      }
    >
      <form
        id="raise"
        className="body"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const get = (key: string) => String(data.get(key) ?? "");
          run(
            () =>
              raise({
                customerId: file.id,
                title: get("title"),
                type: get("type") as IssueType,
                specialistId: get("specialist"),
              }),
            () => {
              toast("المشكلة اترفعت");
              close();
            },
          );
        }}
      >
        <Field label="إيه اللي حصل؟">
          <Input name="title" required minLength={3} maxLength={200} placeholder="مثلًا: الملف اتعلّق بعد تغيير الاسم" />
        </Field>
        <Field label="النوع">
          <Select name="type" label="النوع" options={Object.entries(ISSUE)} />
        </Field>
        {holder ? (
          <small>هتروح لـ {holder}، شغّال على مشكلات العميل ده دلوقتي.</small>
        ) : (
          <Field label="الأخصائي">
            <Select
              name="specialist"
              label="الأخصائي"
              options={[["", "أول واحد يستلمها"], ...specialists.map((s) => [s.id, s.name] as const)]}
            />
          </Field>
        )}
      </form>
    </Dialog>
  );
}
