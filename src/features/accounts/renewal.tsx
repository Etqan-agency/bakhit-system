"use client";
import { CircleX, MessageSquareText, RefreshCw, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { DealDialogs } from "@/features/pipeline/deal-dialogs";
import type { Urgency } from "@/lib/journey";
import { RENEWAL, type RenewalStatus } from "@/lib/labels";
import { days } from "@/lib/plural";
import type { DealChoices } from "@/server/domain/sales";
import { Menu, type MenuItem } from "@/ui/menu";
import { Dialog } from "@/ui/overlays";
import { Button, Chip, Field, Input, Textarea, type Tone } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { except, followUp, refuse } from "./actions";

/** How long is left, in the colour of how urgent that is */
export function LeftChip({ left, urgency }: { left: number | null; urgency: Urgency }) {
  if (left === null) return <Chip>لسه ما بدأش</Chip>;
  if (left < 0) return <Chip tone="bad">خلص من {days(-left)}</Chip>;
  if (left === 0) return <Chip tone="bad">بيخلص النهارده</Chip>;
  return <Chip tone={urgency === "urgent" ? "bad" : urgency === "soon" ? "warn" : "good"}>فاضل {days(left)}</Chip>;
}
const TONE: Record<RenewalStatus, Tone | undefined> = {
  none: undefined,
  followed_up: "info",
  refused: "bad",
  renewed: "good",
};
export const RenewalChip = ({ status }: { status: RenewalStatus }) => (
  <Chip tone={TONE[status]}>{RENEWAL[status]}</Chip>
);

export type RenewalSubject = {
  id: string;
  name: string;
  planId: string | null;
  plan: string | null;
  value: number | null;
  startsOn: string | null;
  endsOn: string | null;
  renewal: RenewalStatus;
};
type Ask = "renew" | "follow" | "refuse" | "except";
type Props = {
  subject: RenewalSubject;
  choices: DealChoices;
  /** the general manager may move the locked dates (BR-07) */
  except?: boolean;
  /** only the renewal itself, for a customer who already left */
  gone?: boolean;
  /** renewed already, so there is nothing to talk about, but wrong dates can still be put right */
  only?: "except";
};
export function RenewalSteps({ subject, choices, except: mayExcept, gone, only }: Props) {
  const [ask, setAsk] = useState<Ask | null>(null);
  const close = () => setAsk(null);
  const items: MenuItem[] = [
    ...(gone || only || subject.renewal === "refused"
      ? []
      : [{ label: "العميل رفض", icon: CircleX, onSelect: () => setAsk("refuse") }]),
    ...(mayExcept && !gone
      ? [{ label: "استثناء إداري للتواريخ", icon: ShieldAlert, onSelect: () => setAsk("except") }]
      : []),
  ];
  return (
    <span className="row">
      {!only && (
        <Button primary icon={RefreshCw} onClick={() => setAsk("renew")}>
          جدّد
        </Button>
      )}
      {!gone && !only && (
        <Button icon={MessageSquareText} onClick={() => setAsk("follow")}>
          تابعته
        </Button>
      )}
      <Menu label={`خطوات تجديد ${subject.name}`} items={items} />
      <DealDialogs
        dialog={
          ask === "renew"
            ? {
                kind: "renew",
                subject: {
                  id: subject.id,
                  name: subject.name,
                  branches: 0,
                  endsOn: subject.endsOn,
                  deal: { planId: subject.planId, plan: subject.plan, value: subject.value, branchesCount: null },
                },
              }
            : null
        }
        choices={choices}
        close={close}
      />
      <TalkDialog kind={ask === "follow" || ask === "refuse" ? ask : null} subject={subject} close={close} />
      <ExceptionDialog open={ask === "except"} subject={subject} close={close} />
    </span>
  );
}

const TALK = {
  follow: {
    icon: MessageSquareText,
    title: "كلّمت العميل على التجديد",
    label: "قال إيه؟",
    hint: "مثلًا: موافق ومستني أول الشهر",
    save: "احفظ",
    done: "المتابعة اتسجّلت",
  },
  refuse: {
    icon: CircleX,
    title: "العميل رفض التجديد",
    label: "السبب",
    hint: "الشغل بيكمّل لحد نهاية الاشتراك، وبعدها الملف بيتقفل",
    save: "سجّل الرفض",
    done: "الرفض اتسجّل",
  },
};
function TalkDialog({
  kind,
  subject,
  close,
}: {
  kind: "follow" | "refuse" | null;
  subject: RenewalSubject;
  close: () => void;
}) {
  const { run, busy, toast } = useRun();
  const [last, setLast] = useState(kind);
  if (kind && kind !== last) setLast(kind);
  if (!last) return null;
  const text = TALK[last];
  const form = `talk-${subject.id}`;
  return (
    <Dialog
      open={kind !== null}
      onOpenChange={close}
      icon={text.icon}
      width={460}
      title={text.title}
      note={subject.name}
      footer={
        <>
          <Button onClick={close}>إلغاء</Button>
          <span className="gap" />
          <Button type="submit" form={form} primary disabled={busy}>
            {text.save}
          </Button>
        </>
      }
    >
      <form
        id={form}
        className="body"
        onSubmit={(e) => {
          e.preventDefault();
          const said = String(new FormData(e.currentTarget).get("said"));
          const customerId = subject.id;
          run(
            () => (last === "follow" ? followUp({ customerId, note: said }) : refuse({ customerId, reason: said })),
            () => {
              toast(text.done);
              close();
            },
          );
        }}
      >
        <Field label={text.label}>
          <Textarea name="said" required minLength={3} maxLength={500} placeholder={text.hint} />
        </Field>
      </form>
    </Dialog>
  );
}

function ExceptionDialog({ open, subject, close }: { open: boolean; subject: RenewalSubject; close: () => void }) {
  const { run, busy, toast } = useRun();
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      icon={ShieldAlert}
      width={500}
      title="استثناء إداري"
      note={`${subject.name}: التواريخ مقفولة، والتغيير بيتسجّل باسمك وسببه`}
      footer={
        <>
          <Button onClick={close}>إلغاء</Button>
          <span className="gap" />
          <Button type="submit" form="exception" primary disabled={busy}>
            غيّر التواريخ
          </Button>
        </>
      }
    >
      <form
        id="exception"
        className="body"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const get = (key: string) => String(data.get(key) ?? "");
          run(
            () =>
              except({ customerId: subject.id, startsOn: get("starts"), endsOn: get("ends"), reason: get("reason") }),
            () => {
              toast("التواريخ اتغيّرت والسبب اتسجّل");
              close();
            },
          );
        }}
      >
        <div className="g2">
          <Field label="بداية الاشتراك">
            <Input type="date" name="starts" required defaultValue={subject.startsOn ?? ""} />
          </Field>
          <Field label="نهاية الاشتراك">
            <Input type="date" name="ends" required defaultValue={subject.endsOn ?? ""} />
          </Field>
        </div>
        <Field label="السبب">
          <Textarea name="reason" required minLength={3} maxLength={500} rows={2} />
        </Field>
      </form>
    </Dialog>
  );
}
