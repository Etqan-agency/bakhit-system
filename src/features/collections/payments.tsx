"use client";
import { BadgeCheck, BellRing, Check, MessageCircle, Phone, Undo2, Wallet } from "lucide-react";
import { useState } from "react";
import { cairoDay, formatDay, timeAgo } from "@/lib/dates";
import { daysBetween, daysSince } from "@/lib/journey";
import { PAY_METHODS } from "@/lib/labels";
import { formatPounds } from "@/lib/money";
import { days } from "@/lib/plural";
import type { PaymentRow } from "@/server/domain/collections";
import Link from "@/ui/link";
import { Dialog } from "@/ui/overlays";
import { Button, Chip, EmptyState, Fact, Field, Input, Progress, Select } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { confirm, remind, revert } from "./actions";
import styles from "./collections.module.css";

function DueChip({ day }: { day: string }) {
  const left = daysBetween(cairoDay(), day);
  if (left < 0) return <Chip tone="bad">متأخرة {days(-left)}</Chip>;
  if (left === 0) return <Chip tone="warn">النهارده</Chip>;
  return <Chip tone={left <= 7 ? "warn" : undefined}>بعد {days(left)}</Chip>;
}

const which = (p: PaymentRow) =>
  `${p.parts > 1 ? `القسط ${p.seq} من ${p.parts}` : "دفعة واحدة"}${p.isRenewal ? " · تجديد" : ""}`;

/** One payment with everything needed to chase it. `named` for lists that mix customers. */
export function PaymentLine({ payment: p, named, onConfirm }: LineProps) {
  const { run, busy, toast } = useRun();
  const ref = { customerId: p.customer.id, id: p.id };
  const today = p.remindedAt !== null && daysSince(p.remindedAt) === 0;
  const about = [which(p), formatDay(new Date(p.dueOn), true), named && p.follower].filter(Boolean).join(" · ");
  return (
    <article className={`stat-row ${styles.payment}`} aria-label={`${p.customer.name}، ${which(p)}`}>
      <span className="duo">
        {named &&
          (p.readable ? (
            <Link href={`/customers/${p.customer.id}?tab=payments`}>
              <strong>{p.customer.name}</strong>
            </Link>
          ) : (
            <strong>{p.customer.name}</strong>
          ))}
        {named ? <small>{about}</small> : <strong>{about}</strong>}
        {!p.receivedAt && (
          <small suppressHydrationWarning>
            {p.remindedAt ? `اتفكّر ${timeAgo(p.remindedAt)}، ${p.remindedBy}` : "ما اتفكّرش لسه"}
          </small>
        )}
        {p.receivedAt && (
          <small>
            {[`وصلت ${formatDay(p.receivedAt)}`, p.method, p.confirmedBy && `أكّدها ${p.confirmedBy}`]
              .filter(Boolean)
              .join(" · ")}
          </small>
        )}
      </span>
      {p.receivedAt ? <Chip tone="good">وصلت</Chip> : <DueChip day={p.dueOn} />}
      <span className={styles.amount}>
        <strong className="num">{formatPounds(p.amount)}</strong>
        {p.parts > 1 && p.dealValue !== null && <small>من {formatPounds(p.dealValue)}</small>}
      </span>
      {!p.receivedAt && (
        <span className={styles.steps}>
          {named && p.contact?.phone && (
            <>
              <a className="btn icon" href={`tel:${p.contact.phone}`} aria-label={`اتصل بـ ${p.contact.name}`}>
                <Phone size={15} />
              </a>
              <a
                className="btn icon"
                href={`https://wa.me/${p.contact.phone.slice(1)}`}
                target="_blank"
                rel="noreferrer"
                aria-label={`واتساب ${p.contact.name}`}
              >
                <MessageCircle size={15} />
              </a>
            </>
          )}
          {p.may.remind && (
            <Button
              icon={today ? Check : BellRing}
              disabled={busy || today}
              onClick={() =>
                run(
                  () => remind(ref),
                  () => toast("اتسجّل إن العميل اتفكّر"),
                )
              }
            >
              تم التذكير
            </Button>
          )}
          {p.may.confirm && (
            <Button primary icon={BadgeCheck} onClick={() => onConfirm(p)}>
              تأكيد استلام
            </Button>
          )}
        </span>
      )}
      {p.receivedAt && p.may.confirm && (
        <Button
          icon={Undo2}
          disabled={busy}
          onClick={() =>
            run(
              () => revert(ref),
              () => toast("التأكيد اتلغى، والدفعة رجعت مستحقة"),
            )
          }
        >
          إلغاء التأكيد
        </Button>
      )}
    </article>
  );
}
type LineProps = { payment: PaymentRow; named?: boolean; onConfirm: (p: PaymentRow) => void };

/** The system only writes down that the money arrived. */
function ConfirmDialog({ payment, close }: { payment: PaymentRow | null; close: () => void }) {
  const { run, busy, toast } = useRun();
  const [last, setLast] = useState(payment);
  if (payment && payment !== last) setLast(payment);
  if (!last) return null;
  const today = cairoDay();
  return (
    <Dialog
      open={payment !== null}
      onOpenChange={close}
      icon={BadgeCheck}
      width={440}
      title={`تأكيد استلام ${formatPounds(last.amount)} ج.م`}
      note={`${last.customer.name} · ${which(last)}`}
      footer={
        <>
          <Button onClick={close}>إلغاء</Button>
          <span className="gap" />
          <Button type="submit" form="confirm-payment" primary disabled={busy}>
            الفلوس وصلت
          </Button>
        </>
      }
    >
      <form
        id="confirm-payment"
        className="body"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          run(
            () =>
              confirm({
                customerId: last.customer.id,
                id: last.id,
                receivedOn: String(data.get("day")),
                method: String(data.get("method")) as (typeof PAY_METHODS)[number],
              }),
            () => {
              toast(`اتأكد استلام ${formatPounds(last.amount)} ج.م`);
              close();
            },
          );
        }}
      >
        <div className="g2">
          <Field label="وصلت إمتى؟">
            <Input type="date" name="day" required max={today} defaultValue={today} />
          </Field>
          <Field label="طريقة الدفع">
            <Select name="method" label="طريقة الدفع" options={PAY_METHODS.map((m) => [m, m] as const)} />
          </Field>
        </div>
      </form>
    </Dialog>
  );
}

type Group = { title: string; payments: PaymentRow[] };
/** Payments of many customers under headings, or a plain list when there is one group without a title */
export function PaymentGroups({ groups, named = true }: { groups: Group[]; named?: boolean }) {
  const [confirming, setConfirming] = useState<PaymentRow | null>(null);
  return (
    <>
      {groups
        .filter((g) => g.payments.length)
        .map((g) => (
          <section key={g.title} className="stack">
            {g.title && (
              <div className="between">
                <h2>
                  {g.title} <small className="num">{g.payments.length}</small>
                </h2>
                <small>
                  <span className="num">{formatPounds(g.payments.reduce((n, p) => n + p.amount, 0))}</span> ج.م
                </small>
              </div>
            )}
            {g.payments.map((p) => (
              <PaymentLine key={p.id} payment={p} named={named} onConfirm={setConfirming} />
            ))}
          </section>
        ))}
      <ConfirmDialog payment={confirming} close={() => setConfirming(null)} />
    </>
  );
}

/** The payments tab of the customer file */
export function Payments({ payments }: { payments: PaymentRow[] }) {
  if (!payments.length) return <EmptyState icon={Wallet} title="مفيش دفعات متسجّلة" />;
  const sum = (rows: PaymentRow[]) => rows.reduce((n, p) => n + p.amount, 0);
  const paid = sum(payments.filter((p) => p.receivedAt));
  const all = sum(payments);
  const deals = [...new Set(payments.map((p) => p.dealId))].reverse();
  return (
    <div className="stack" style={{ gap: 16 }}>
      <h2>الدفعات</h2>
      <div className={styles.sums}>
        <Fact label="مدفوع">
          <span className="num">{formatPounds(paid)}</span> ج.م
        </Fact>
        <Fact label="متبقي">
          <span className="num">{formatPounds(all - paid)}</span> ج.م
        </Fact>
      </div>
      <Progress label="نسبة المدفوع" value={Math.round((paid / all) * 100)} />
      <PaymentGroups
        named={false}
        groups={deals.map((id) => {
          const own = payments.filter((p) => p.dealId === id);
          const first = own[0];
          const title =
            deals.length < 2 ? "" : first?.isRenewal ? `تجديد ${formatDay(new Date(first.dueOn), true)}` : "أول اشتراك";
          return { title, payments: own };
        })}
      />
    </div>
  );
}
