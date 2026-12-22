"use client";
import { UserRound, Zap } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { addUpdate, quickView, search } from "@/features/customers/actions";
import { add } from "@/features/operations/actions";
import { normalizeArabic } from "@/lib/arabic";
import { ACTIVITY, type ActivityType, STAGE, type Stage, WORKING } from "@/lib/labels";
import { Keys } from "@/ui/interactive";
import { Dialog } from "@/ui/overlays";
import { Button, Field, Input, Pit, SearchInput, Select } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { remind } from "./actions";
import { chosenDay, RemindWhen } from "./forms";
import styles from "./needs.module.css";

type Kind = "update" | "remind" | "task";
type Customer = { id: string; name: string; stage: Stage };
const LINE: Record<Kind, { label: string; hint: string; done: string }> = {
  update: { label: "حصل إيه؟", hint: "كلّمته وهيرد بكرة", done: "التواصل اتسجّل" },
  remind: { label: "أفكّرك بإيه؟ (اختياري)", hint: "أسأله عن رد شريكه", done: "هفكّرك الصبح يومها" },
  task: { label: "المهمة", hint: "رفع صور الفرع الجديد", done: "المهمة اتضافت" },
};
const busyElsewhere = (target: EventTarget | null) =>
  (target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable]") !== null) ||
  document.querySelector("[role=dialog], [role=menu]") !== null;

/** N from any page, unless something is being typed */
export function useQuick() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // e.code, so it also works while the keyboard is set to Arabic
      if (e.code !== "KeyN" || e.metaKey || e.ctrlKey || e.altKey || e.repeat || busyElsewhere(e.target)) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return { open, setOpen };
}

export function Quick({ open, setOpen }: ReturnType<typeof useQuick>) {
  return (
    <Dialog open={open} onOpenChange={setOpen} icon={Zap} width={480} title="تسجيل سريع">
      <Entry close={() => setOpen(false)} />
    </Dialog>
  );
}

function Entry({ close }: { close: () => void }) {
  const { run, busy, toast } = useRun();
  const here = /^\/customers\/([0-9a-f-]{36})/.exec(usePathname())?.[1];
  const [kind, setKind] = useState<Kind>("update");
  const [customer, setCustomer] = useState<Customer | null>(null);
  useEffect(() => {
    // On a customer's file it is almost always about that customer.
    if (here) {
      quickView(here).then(
        (r) => r.ok && r.data && setCustomer({ id: here, name: r.data.file.name, stage: r.data.file.stage }),
        () => {},
      );
    }
  }, [here]);
  const working = !customer || WORKING.includes(customer.stage);
  const chosen = kind === "task" && !working ? "update" : kind;
  const line = LINE[chosen];
  return (
    <form
      className="body"
      style={{ paddingBottom: 16 }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!customer) return;
        const customerId = customer.id;
        const data = new FormData(e.currentTarget);
        const text = String(data.get("line"));
        run(
          () => {
            if (chosen === "remind") return remind({ customerId, day: chosenDay(data), note: text });
            if (chosen === "task") return add({ customerId, templateId: "", title: text, branchId: "", dueOn: "" });
            return addUpdate({ customerId, type: data.get("type") as ActivityType, body: text });
          },
          () => {
            toast(line.done);
            close();
          },
        );
      }}
    >
      <Keys
        label="نوع التسجيل"
        value={chosen}
        onChange={setKind}
        options={[
          ["update", "تسجيل تواصل"],
          ["remind", "ذكّرني"],
          ...(working ? ([["task", "مهمة تشغيل"]] as const) : []),
        ]}
      />
      {customer ? (
        <>
          <div className={styles.picked}>
            <strong>{customer.name}</strong>
            <button type="button" className="link" onClick={() => setCustomer(null)}>
              عميل تاني
            </button>
          </div>
          {chosen === "remind" && <RemindWhen />}
          <Field label={line.label}>
            <Input name="line" autoFocus required={chosen !== "remind"} maxLength={200} placeholder={line.hint} />
          </Field>
          <div className="between">
            {chosen === "update" ? (
              <Select name="type" label="نوع التحديث" options={Object.entries(ACTIVITY) as [ActivityType, string][]} />
            ) : (
              <span />
            )}
            <Button type="submit" primary disabled={busy}>
              سجّل
            </Button>
          </div>
        </>
      ) : (
        <PickCustomer onPick={setCustomer} />
      )}
    </form>
  );
}

function PickCustomer({ onPick }: { onPick: (customer: Customer) => void }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Customer[] | null>(null);
  const [at, setAt] = useState(0);
  const latest = useRef("");
  const needle = normalizeArabic(query);
  useEffect(() => {
    latest.current = needle;
    if (needle.length < 2) return setFound(null);
    const wait = setTimeout(async () => {
      const result = await search(needle).catch(() => null);
      if (latest.current !== needle) return;
      setAt(0);
      setFound(result?.ok ? result.data : []);
    }, 160);
    return () => clearTimeout(wait);
  }, [needle]);
  return (
    <>
      <SearchInput
        placeholder="اكتب اسم العميل أو رقمه"
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          const move = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
          if (move && found?.length) {
            e.preventDefault();
            setAt((i) => (i + move + found.length) % found.length);
          }
          if (e.key === "Enter") {
            e.preventDefault();
            const hit = found?.[at];
            if (hit) onPick(hit);
          }
        }}
      />
      <div className={styles.found} role="listbox" aria-label="العملاء">
        {found?.map((c, i) => (
          <button
            key={c.id}
            type="button"
            role="option"
            className="hit"
            aria-selected={i === at}
            onPointerMove={() => setAt(i)}
            onClick={() => onPick(c)}
          >
            <Pit icon={UserRound} />
            <strong className="duo">{c.name}</strong>
            <small>{STAGE[c.stage]}</small>
          </button>
        ))}
        {found && !found.length && <p className="empty">مفيش عميل بالاسم ده عندك.</p>}
      </div>
    </>
  );
}
