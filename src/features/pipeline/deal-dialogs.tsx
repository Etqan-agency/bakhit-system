"use client";
import { CircleX, FileUp, HandCoins, Handshake, Pencil, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { cairoDay } from "@/lib/dates";
import { formatPounds, parsePounds } from "@/lib/money";
import { paymentsProblem, splitPayments } from "@/lib/payments";
import type { DealChoices } from "@/server/domain/sales";
import { Dialog, useToast } from "@/ui/overlays";
import { Button, Field, Input, Select, Textarea } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { correct, lose, offer } from "./actions";
import styles from "./pipeline.module.css";

export type DealSubject = {
  id: string;
  name: string;
  branches: number;
  /** when the term being renewed ends */
  endsOn?: string | null;
  deal: { planId: string | null; value: number | null; branchesCount: number | null; paidOn?: string | null };
};
export type DealDialog = { kind: "win" | "lose" | "offer" | "correct" | "renew"; subject: DealSubject };
type Props = { choices: DealChoices; close: () => void };

export function DealDialogs({ dialog, ...props }: Props & { dialog: DealDialog | null }) {
  // The last one stays while its window fades out.
  const [last, setLast] = useState(dialog);
  if (dialog && dialog !== last) setLast(dialog);
  if (!last) return null;
  const { kind, subject } = last;
  const open = dialog !== null;
  const key = `${kind}-${subject.id}`;
  if (kind === "lose") return <Lose key={key} open={open} subject={subject} {...props} />;
  if (kind === "offer") return <Offer key={key} open={open} subject={subject} {...props} />;
  return <Win key={key} open={open} subject={subject} kind={kind} {...props} />;
}

type One = Props & { open: boolean; subject: DealSubject };
const Actions = ({ form, label, busy, close }: { form: string; label: string; busy: boolean; close: () => void }) => (
  <>
    <Button onClick={close}>إلغاء</Button>
    <span className="gap" />
    <Button type="submit" form={form} primary disabled={busy}>
      {label}
    </Button>
  </>
);
const asText = (piasters: number | null) => (piasters === null ? "" : formatPounds(piasters));
const PARTS = [1, 2, 3, 4, 6, 12];

const WIN = {
  win: { icon: Handshake, title: "صفقة رابحة", save: "سجّل الصفقة", done: "مبروك! الصفقة اتكسبت والتجهيز اتفتح" },
  correct: { icon: Pencil, title: "تصحيح الصفقة", save: "احفظ", done: "الصفقة اتصحّحت" },
  renew: { icon: RefreshCw, title: "تجديد الاشتراك", save: "جدّد", done: "الاشتراك اتجدد" },
};
/** BR-01: plan, value, receipt and branches. `correct` fixes a deal already won, `renew` adds the next one. */
function Win({ open, subject, choices, close, kind }: One & { kind: keyof typeof WIN }) {
  const correcting = kind === "correct";
  const text = WIN[kind];
  const router = useRouter();
  const toast = useToast();
  const { run, busy: saving } = useRun();
  const [sending, send] = useTransition();
  const [value, setValue] = useState(asText(subject.deal.value));
  const [paidOn, setPaidOn] = useState((correcting && subject.deal.paidOn) || cairoDay());
  const [parts, setParts] = useState(1);
  /** Filled in once somebody changes a suggested payment by hand */
  const [custom, setCustom] = useState<{ amount: string; dueOn: string }[] | null>(null);
  const [receipt, setReceipt] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = saving || sending;

  const total = parsePounds(value);
  const suggested = splitPayments(total ?? 0, parts, paidOn || cairoDay());
  const payments = custom ?? suggested.map((p) => ({ amount: formatPounds(p.amount), dueOn: p.dueOn }));
  const again = (change: () => void) => {
    change();
    setCustom(null);
    setProblem(null);
  };
  const edit = (at: number, change: Partial<(typeof payments)[number]>) => {
    setCustom(payments.map((p, i) => (i === at ? { ...p, ...change } : p)));
    setProblem(null);
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    if (!total) return setProblem("اكتب قيمة الصفقة أرقام بس، زي 12500.");
    const read = payments.map((p) => ({ amount: parsePounds(p.amount) ?? 0, dueOn: p.dueOn }));
    const wrong = paymentsProblem(total, paidOn, read);
    if (wrong) return setProblem(wrong);
    const terms = { planId: String(data.get("plan")), value, paidOn, payments };
    const done = (text: string) => {
      toast(text);
      close();
    };
    if (correcting)
      return run(
        () => correct({ customerId: subject.id, ...terms }),
        () => done(text.done),
      );
    if (!receipt) return setProblem("ارفع إيصال الدفع.");
    const body = new FormData();
    body.set("file", receipt);
    body.set(
      "deal",
      JSON.stringify({
        ...terms,
        ...(kind === "win" && { branchesCount: Number(data.get("branches")) }),
        ...(kind === "renew" && { endsOn: subject.endsOn }),
      }),
    );
    send(async () => {
      const response = await fetch(`/api/customers/${subject.id}/${kind}`, { method: "POST", body }).catch(() => null);
      if (response?.ok) {
        done(text.done);
        return router.refresh();
      }
      const { error } = (await response?.json().catch(() => null)) ?? {};
      setProblem(error ?? "مفيش اتصال بالسيرفر. جرّب تاني.");
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      icon={text.icon}
      width={560}
      title={text.title}
      note={subject.name}
      footer={<Actions form="win" label={text.save} busy={busy} close={close} />}
    >
      <form id="win" className="body" onSubmit={submit}>
        <div className="g2">
          <Field label="الخطة">
            <Select
              name="plan"
              label="الخطة"
              defaultValue={subject.deal.planId ?? undefined}
              options={choices.plans
                .filter((p) => kind !== "renew" || p.months !== null)
                .map((p) => [p.id, p.name] as const)}
            />
          </Field>
          <Field label="القيمة بالجنيه">
            <Input
              inputMode="decimal"
              dir="ltr"
              required
              value={value}
              onChange={(e) => again(() => setValue(e.target.value))}
            />
          </Field>
          <Field label="تاريخ الدفع">
            <Input
              type="date"
              required
              max={cairoDay()}
              value={paidOn}
              onChange={(e) => again(() => setPaidOn(e.target.value))}
            />
          </Field>
          {kind === "win" && (
            <Field label="عدد الفروع">
              <Input
                name="branches"
                type="number"
                dir="ltr"
                required
                min={1}
                max={200}
                defaultValue={Math.max(subject.branches, subject.deal.branchesCount ?? 1, 1)}
              />
            </Field>
          )}
        </div>
        {!correcting && (
          <div className={styles.receipt}>
            <label className="btn file-pick">
              <FileUp size={15} />
              إيصال الدفع
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,application/pdf"
                onChange={(e) => {
                  setReceipt(e.target.files?.[0] ?? null);
                  setProblem(null);
                }}
              />
            </label>
            <small>{receipt ? <bdi>{receipt.name}</bdi> : "صورة أو PDF"}</small>
          </div>
        )}
        <Field label="هيدفع على">
          <Select
            label="هيدفع على"
            value={String(parts)}
            onChange={(e) => again(() => setParts(Number(e.target.value)))}
            options={PARTS.map((n) => [String(n), n === 1 ? "دفعة واحدة" : n === 2 ? "دفعتين" : `${n} دفعات`] as const)}
          />
        </Field>
        {parts > 1 && (
          <div className={styles.payments}>
            {payments.map((p, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a payment is its place in the plan
              <div key={i} className={styles.payment}>
                <small className="num">{i + 1}</small>
                <Input
                  aria-label={`مبلغ الدفعة ${i + 1}`}
                  inputMode="decimal"
                  dir="ltr"
                  value={p.amount}
                  onChange={(e) => edit(i, { amount: e.target.value })}
                />
                <Input
                  aria-label={`تاريخ الدفعة ${i + 1}`}
                  type="date"
                  value={p.dueOn}
                  disabled={i === 0}
                  onChange={(e) => edit(i, { dueOn: e.target.value })}
                />
              </div>
            ))}
          </div>
        )}
        {problem && (
          <p className="form-error" role="alert">
            {problem}
          </p>
        )}
      </form>
    </Dialog>
  );
}

function Lose({ open, subject, choices, close }: One) {
  const { run, busy, toast } = useRun();
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      icon={CircleX}
      width={440}
      title="صفقة خاسرة"
      note={subject.name}
      footer={<Actions form="lose" label="اقفل الصفقة" busy={busy} close={close} />}
    >
      <form
        id="lose"
        className="body"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          run(
            () =>
              lose({
                customerId: subject.id,
                reasonId: String(data.get("reason") ?? ""),
                note: String(data.get("note")),
              }),
            () => {
              toast("الصفقة اتقفلت. لو العميل رجع، رجّعها للمتابعة");
              close();
            },
          );
        }}
      >
        <Field label="السبب">
          <Select
            name="reason"
            label="السبب"
            required
            defaultValue=""
            options={[["", "اختار السبب"], ...choices.reasons.map((r) => [r.id, r.name] as const)]}
          />
        </Field>
        <Field label="تفاصيل (اختياري)">
          <Textarea name="note" maxLength={500} rows={2} />
        </Field>
      </form>
    </Dialog>
  );
}

function Offer({ open, subject, choices, close }: One) {
  const { run, busy, toast } = useRun();
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      icon={HandCoins}
      width={440}
      title="العرض"
      note={subject.name}
      footer={<Actions form="offer" label="احفظ" busy={busy} close={close} />}
    >
      <form
        id="offer"
        className="body"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          run(
            () => offer({ customerId: subject.id, planId: String(data.get("plan")), value: String(data.get("value")) }),
            () => {
              toast("العرض اتحفظ");
              close();
            },
          );
        }}
      >
        <Field label="الخطة">
          <Select
            name="plan"
            label="الخطة"
            defaultValue={subject.deal.planId ?? ""}
            options={[["", "لسه ما اتحددتش"], ...choices.plans.map((p) => [p.id, p.name] as const)]}
          />
        </Field>
        <Field label="القيمة بالجنيه">
          <Input name="value" inputMode="decimal" dir="ltr" defaultValue={asText(subject.deal.value)} />
        </Field>
      </form>
    </Dialog>
  );
}
