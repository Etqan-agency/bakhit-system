"use client";
import { Check, PackageCheck, Plus, Trash2, Undo2, UserRoundSearch } from "lucide-react";
import { useOptimistic, useState } from "react";
import { formatDay } from "@/lib/dates";
import { ONBOARDING } from "@/lib/labels";
import { requirements as countRequirements } from "@/lib/plural";
import type { CustomerFile } from "@/server/domain/customer-file";
import type { Requirement } from "@/server/domain/onboarding";
import { Dialog } from "@/ui/overlays";
import { Button, Chip, Field, IconButton, Input, Progress, Select, Textarea } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { ask, complete, drop, receive, resume, wait } from "./actions";
import { completed } from "./completed";
import styles from "./pipeline.module.css";

type Props = { file: CustomerFile; requirements: Requirement[]; onCompleted?: () => void };
/** What onboarding needs, for the whole customer first and then branch by branch */
export function Checklist({ file, requirements, onCompleted }: Props) {
  const { run, busy, toast } = useRun();
  const [list, tick] = useOptimistic(requirements, (all, id: string) =>
    all.map((r) => (r.id === id ? { ...r, receivedAt: r.receivedAt ? null : new Date(), receivedBy: null } : r)),
  );
  const [waiting, setWaiting] = useState(false);
  const { onboarding } = file;
  if (!onboarding) return null;
  const may = file.abilities.onboarding;
  const missing = list.filter((r) => !r.receivedAt);
  const done = onboarding.column === "complete";
  const running = onboarding.column === "in_progress" || onboarding.column === "awaiting_customer";
  const groups = [...new Set(list.map((r) => r.branch?.id ?? null))].map((id) => ({
    id,
    name: list.find((r) => r.branch?.id === id)?.branch?.name ?? "للعميل كله",
    items: list.filter((r) => (r.branch?.id ?? null) === id),
  }));
  const toggle = (r: Requirement) =>
    run(() => {
      tick(r.id);
      return receive({ customerId: file.id, id: r.id, received: !r.receivedAt });
    });

  return (
    <div className="stack">
      <div className="between">
        <h2>التجهيز</h2>
        <Chip tone={done ? "good" : onboarding.column === "awaiting_customer" ? "warn" : "info"}>
          {ONBOARDING[onboarding.column]}
        </Chip>
      </div>
      {list.length > 0 && (
        <Progress label="المتطلبات اللي وصلت" value={((list.length - missing.length) / list.length) * 100} />
      )}
      <small>
        {missing.length ? `لسه ناقص ${countRequirements(missing.length)}` : "كل المتطلبات وصلت"}
        {onboarding.waitingFor && ` · مستنيين من العميل: ${onboarding.waitingFor}`}
      </small>
      {groups.map((g) => (
        <div key={g.id ?? "all"} className={styles.group}>
          <h3>{g.name}</h3>
          <div className="ticks">
            {g.items.map((r) => (
              <div key={r.id} className={styles.item}>
                {/* biome-ignore lint/a11y/useSemanticElements: styled as in the design system */}
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={r.receivedAt !== null}
                  aria-label={`${r.label}، ${g.name}`}
                  disabled={!may || busy || (done && r.receivedAt !== null)}
                  onClick={() => toggle(r)}
                >
                  <i>
                    <Check size={12} strokeWidth={3.5} />
                  </i>
                  <span>{r.label}</span>
                </button>
                {r.receivedAt && (
                  <small>
                    وصل {formatDay(r.receivedAt)}
                    {r.receivedBy && ` · ${r.receivedBy}`}
                  </small>
                )}
                {!r.receivedAt && file.abilities.assign && (
                  <IconButton
                    icon={Trash2}
                    label={`مش محتاجين ${r.label}`}
                    disabled={busy}
                    onClick={() => run(() => drop({ customerId: file.id, id: r.id }))}
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      ))}
      {may && (
        <form
          className={styles.ask}
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const data = new FormData(form);
            run(
              () =>
                ask({ customerId: file.id, branchId: String(data.get("branch")), label: String(data.get("label")) }),
              () => form.reset(),
            );
          }}
        >
          <Input
            name="label"
            aria-label="متطلب جديد"
            placeholder="محتاجين حاجة كمان من العميل؟"
            required
            maxLength={200}
          />
          <Select
            name="branch"
            label="لأنهي فرع"
            options={[["", "للعميل كله"], ...file.branches.map((b) => [b.id, b.name] as const)]}
          />
          <Button type="submit" icon={Plus} disabled={busy}>
            ضيف
          </Button>
        </form>
      )}
      {may && running && (
        <div className={styles.moves}>
          <Button
            primary
            icon={PackageCheck}
            disabled={busy || missing.length > 0}
            onClick={() =>
              run(
                () => complete(file.id),
                (stage) => {
                  toast(completed(stage));
                  onCompleted?.();
                },
              )
            }
          >
            التجهيز اكتمل
          </Button>
          {onboarding.column === "in_progress" ? (
            <Button icon={UserRoundSearch} onClick={() => setWaiting(true)}>
              مستنيين العميل
            </Button>
          ) : (
            <Button icon={Undo2} disabled={busy} onClick={() => run(() => resume(file.id))}>
              رجّعه للتجهيز
            </Button>
          )}
        </div>
      )}
      <WaitDialog
        customer={waiting ? { id: file.id, name: file.name } : null}
        suggestion={missing.map((r) => r.label)}
        close={() => setWaiting(false)}
      />
    </div>
  );
}

type WaitProps = {
  customer: { id: string; name: string } | null;
  suggestion?: string[];
  close: () => void;
};
export function WaitDialog({ customer, suggestion = [], close }: WaitProps) {
  const { run, busy } = useRun();
  return (
    <Dialog
      open={customer !== null}
      onOpenChange={close}
      icon={UserRoundSearch}
      width={440}
      title="مستنيين إيه من العميل؟"
      note={customer?.name}
      footer={
        <>
          <Button onClick={close}>إلغاء</Button>
          <span className="gap" />
          <Button type="submit" form="wait" primary disabled={busy}>
            احفظ
          </Button>
        </>
      }
    >
      <form
        id="wait"
        className="body"
        onSubmit={(e) => {
          e.preventDefault();
          const waitingFor = String(new FormData(e.currentTarget).get("for"));
          if (!customer) return;
          run(() => wait({ customerId: customer.id, waitingFor }), close);
        }}
      >
        <Field label="المطلوب منه">
          <Textarea
            name="for"
            required
            minLength={2}
            maxLength={300}
            rows={2}
            defaultValue={[...new Set(suggestion)].join("، ").slice(0, 300)}
          />
        </Field>
      </form>
    </Dialog>
  );
}
