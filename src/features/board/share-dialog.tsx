"use client";
import { Share2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { SLOT } from "@/lib/labels";
import { customers } from "@/lib/plural";
import { fits } from "@/lib/share";
import type { Pile, Proposal } from "@/server/domain/share";
import { Dialog } from "@/ui/overlays";
import { Button, Chip, EmptyState, Select, Skeleton } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { propose, share } from "./actions";
import styles from "./board.module.css";

type Props = {
  open: boolean;
  close: () => void;
  pile: Pile /** whose work it is, when it is somebody's */;
  name?: string;
};

/** BR-18: the proposal by workload, every line of it open to change before anything happens. */
export function ShareDialog({ open, close, pile, name }: Props) {
  const { run, busy, toast } = useRun();
  const [plan, setPlan] = useState<Proposal | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [to, setTo] = useState<(string | null)[]>([]);
  const key = JSON.stringify(pile);
  const load = useCallback(async () => {
    setPlan(null);
    setFailed(null);
    const result = await propose(JSON.parse(key) as Pile).catch(() => null);
    if (!result?.ok) return setFailed(result?.error ?? "مفيش اتصال بالسيرفر. جرّب تاني.");
    setPlan(result.data);
    setTo(result.data.items.map((i) => i.to));
  }, [key]);
  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const items = plan?.items ?? [];
  const people = plan?.people ?? [];
  const gets = (id: string) => to.filter((t) => t === id).length;
  const list = items.flatMap(({ customerId, slot, from }, i) => {
    const userId = to[i];
    return userId ? [{ customerId, slot, from, userId }] : [];
  });
  const involved = people.filter((p) => items.some((i) => fits(p, i.slot)));
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      icon={Share2}
      width={700}
      title={name ? `وزّع شغل ${name}` : "وزّعهم حسب الحمل"}
      note={name ? "كل عميل بيروح للأقل حمل في نفس الدور" : "slot" in pile ? SLOT[pile.slot] : undefined}
      footer={
        items.length > 0 && (
          <>
            <Button onClick={close}>إلغاء</Button>
            <span className="gap" />
            <Button
              primary
              icon={Share2}
              disabled={busy || !list.length}
              onClick={() =>
                run(
                  () => share(list),
                  (moved) => {
                    toast(
                      moved === list.length
                        ? `اتوزّع ${customers(new Set(list.map((l) => l.customerId)).size)}`
                        : `اتوزّع ${moved} من ${list.length}. الباقي زميلك استلمه قبلك`,
                    );
                    close();
                  },
                )
              }
            >
              وزّع {list.length ? customers(new Set(list.map((l) => l.customerId)).size) : ""}
            </Button>
          </>
        )
      }
    >
      <div className="body" style={{ minHeight: 160 }}>
        {failed ? (
          <EmptyState title="ما عرفناش نجهّز التوزيع">{failed}</EmptyState>
        ) : !plan ? (
          <div className="stack" aria-busy>
            <Skeleton height={34} />
            <Skeleton height={34} />
            <Skeleton height={34} />
          </div>
        ) : !items.length ? (
          <EmptyState title="مفيش حاجة تتوزّع">
            {name ? `${name} مش معاه عملاء دلوقتي.` : "كل العملاء معاهم مسؤول."}
          </EmptyState>
        ) : (
          <>
            <ul className={styles.loads} aria-label="الحمل بعد التوزيع">
              {involved.map((p) => (
                <li key={p.id} data-away={p.away}>
                  <strong>{p.name}</strong>
                  {p.away ? (
                    <Chip tone="warn">في إجازة</Chip>
                  ) : (
                    <small>
                      الحمل <span className="num">{p.load}</span>
                      {gets(p.id) > 0 && (
                        <>
                          {" ← "}
                          <b className="num">{p.load + gets(p.id)}</b>
                        </>
                      )}
                    </small>
                  )}
                </li>
              ))}
            </ul>
            <ul className={styles.shares}>
              {items.map((item, i) => (
                <li key={`${item.customerId}:${item.slot}`}>
                  <span className="duo">
                    <strong>{item.name}</strong>
                    {name && <small>{SLOT[item.slot]}</small>}
                  </span>
                  <Select
                    label={`مسؤول ${item.name}`}
                    value={to[i] ?? ""}
                    onChange={(e) => setTo(to.map((t, n) => (n === i ? e.target.value || null : t)))}
                    options={[
                      ["", name ? "سيبه معاه" : "سيبه دلوقتي"],
                      ...people
                        .filter((p) => fits(p, item.slot))
                        .map((p) => [p.id, p.away ? `${p.name} (في إجازة)` : p.name] as const),
                    ]}
                  />
                </li>
              ))}
            </ul>
            {to.some((t) => t === null) && (
              <small>اللي من غير اسم مش هيتوزّع. ممكن مفيش حد متاح من نفس الوظيفة النهارده.</small>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
