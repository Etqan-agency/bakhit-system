"use client";
import { ArrowDown, ArrowUp, Check, Pencil, Plus, ShieldCheck } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type FormEvent, useState } from "react";
import { CATALOG, type CatalogName } from "@/lib/catalog";
import { counted } from "@/lib/plural";
import { TWO_FACTOR_FOR, type TwoFactorFor } from "@/lib/two-factor";
import type { Entry } from "@/server/domain/catalog";
import { Keys, Switch } from "@/ui/interactive";
import { spring } from "@/ui/motion";
import { Dialog } from "@/ui/overlays";
import { Button, IconButton, Input } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { add, followUp, move, rename, turn, twoFactorRule } from "./actions";
import styles from "./settings.module.css";

const months = (n: number) => counted(n, ["شهر", "شهرين", "شهور", "شهر"]);

export function CatalogList({ list, entries }: { list: CatalogName; entries: Entry[] }) {
  const { run, busy, toast } = useRun();
  const [editing, setEditing] = useState<string | null>(null);
  const { title, note } = CATALOG[list];
  const create = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const input = {
      list,
      name: String(data.get("name")),
      months: Number(data.get("months")) || null,
      perBranch: data.has("perBranch"),
    };
    run(
      () => add(input),
      () => {
        form.reset();
        toast(`اتضافت «${input.name.trim()}»`);
      },
    );
  };
  return (
    <section className={styles.list} aria-label={title}>
      <div>
        <h2>{title}</h2>
        <small>{note}</small>
      </div>
      <ul>
        <AnimatePresence initial={false}>
          {entries.map((entry, i) => (
            <motion.li key={entry.id} layout="position" transition={spring} data-off={!entry.active}>
              {editing === entry.id ? (
                <form
                  className={styles.edit}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const name = String(new FormData(e.currentTarget).get("name"));
                    run(
                      () => rename({ list, id: entry.id, name }),
                      () => setEditing(null),
                    );
                  }}
                >
                  <Input
                    name="name"
                    aria-label={`اسم ${entry.name}`}
                    defaultValue={entry.name}
                    required
                    minLength={2}
                    maxLength={120}
                    autoFocus
                    onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
                  />
                  <IconButton type="submit" icon={Check} label="حفظ" disabled={busy} />
                </form>
              ) : (
                <>
                  <span className="duo">
                    <strong>{entry.name}</strong>
                    {list === "plans" && <small>{entry.months ? months(entry.months) : "مرة واحدة"}</small>}
                    {entry.perBranch && <small>لكل فرع</small>}
                  </span>
                  <IconButton
                    icon={ArrowUp}
                    label={`طلّع ${entry.name}`}
                    disabled={busy || i === 0}
                    onClick={() => run(() => move({ list, id: entry.id, by: -1 }))}
                  />
                  <IconButton
                    icon={ArrowDown}
                    label={`نزّل ${entry.name}`}
                    disabled={busy || i === entries.length - 1}
                    onClick={() => run(() => move({ list, id: entry.id, by: 1 }))}
                  />
                  <IconButton icon={Pencil} label={`تعديل ${entry.name}`} onClick={() => setEditing(entry.id)} />
                  <Switch
                    label={`${entry.name} شغالة`}
                    checked={entry.active}
                    onChange={(on) => run(() => turn({ list, id: entry.id, on }))}
                  />
                </>
              )}
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      <form className={styles.add} onSubmit={create}>
        <Input
          name="name"
          aria-label={`إضافة في ${title}`}
          placeholder="اسم جديد"
          required
          minLength={2}
          maxLength={120}
        />
        {list === "plans" && (
          <Input
            name="months"
            aria-label="عدد الشهور"
            type="number"
            min={1}
            max={60}
            placeholder="شهور"
            title="سيبها فاضية لو مرة واحدة"
          />
        )}
        {list === "requirements" && (
          <span className="checks">
            <label>
              <input type="checkbox" name="perBranch" />
              لكل فرع
            </label>
          </span>
        )}
        <Button type="submit" icon={Plus} disabled={busy}>
          ضيف
        </Button>
      </form>
    </section>
  );
}

/** Who has to sign in with a code as well */
export function TwoFactorRule({ value }: { value: TwoFactorFor }) {
  const { run, busy, toast } = useRun();
  const [asked, setAsked] = useState<TwoFactorFor | null>(null);
  const save = (next: TwoFactorFor) =>
    run(
      () => twoFactorRule(next),
      () => {
        setAsked(null);
        toast("اتحفظت");
      },
    );
  return (
    <>
      <Keys
        label="الدخول بخطوتين إجباري على"
        value={value}
        // Making it compulsory stops people in the middle of their work.
        onChange={(next) => (next === "nobody" ? save(next) : next !== value && setAsked(next))}
        options={Object.entries(TWO_FACTOR_FOR) as [TwoFactorFor, string][]}
      />
      <Dialog
        open={asked !== null}
        onOpenChange={() => setAsked(null)}
        icon={ShieldCheck}
        width={480}
        title="تخلّيه إجباري؟"
        footer={
          <>
            <Button onClick={() => setAsked(null)}>إلغاء</Button>
            <span className="gap" />
            <Button primary disabled={busy} onClick={() => asked && save(asked)}>
              خلّيه إجباري
            </Button>
          </>
        }
      >
        <p className="body">
          {asked === "managers" ? "كل مدير" : "كل موظف"} مش مشغّله هيقف شغله دلوقتي لحد ما ينزّل تطبيق الأكواد على موبايله
          ويشغّله، وإنت كمان لو لسه ما شغّلتوش. بلّغهم الأول.
        </p>
      </Dialog>
    </>
  );
}

export function FollowUpDays({ value }: { value: number }) {
  const { run, busy, toast } = useRun();
  return (
    <form
      className={styles.days}
      onSubmit={(e) => {
        e.preventDefault();
        const days = String(new FormData(e.currentTarget).get("days"));
        run(
          () => followUp(days),
          () => toast("اتحفظت"),
        );
      }}
    >
      <Input name="days" type="number" min={1} max={30} required defaultValue={value} aria-label="عدد الأيام" />
      <Button type="submit" disabled={busy}>
        حفظ
      </Button>
    </form>
  );
}
