"use client";
import { ChevronLeft, ChevronRight, ClockAlert, ClockPlus, Pencil, Timer, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { addDays, cairoDay, formatDay, formatTime, formatWeekday } from "@/lib/dates";
import { cairoTime, formatSpan } from "@/lib/time";
import type { PersonWeek } from "@/server/domain/time";
import { Block } from "@/ui/interactive";
import Link from "@/ui/link";
import { Dialog } from "@/ui/overlays";
import { Button, Chip, EmptyState, Field, Input } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { correct, remove } from "./actions";
import styles from "./time.module.css";

export function WeekSteps({ path, sunday, latest }: { path: string; sunday: string; latest: string }) {
  const to = (day: string) => (day === latest ? path : `${path}?week=${day}`);
  const last = addDays(sunday, 6);
  return (
    <div className={styles.steps}>
      <Link className="btn icon" href={to(addDays(sunday, -7))} aria-label="الأسبوع اللي قبله" scroll={false}>
        <ChevronRight size={16} />
      </Link>
      <span>
        {formatDay(new Date(sunday))} لـ {formatDay(new Date(last))}
      </span>
      {sunday < latest && (
        <Link className="btn icon" href={to(addDays(sunday, 7))} aria-label="الأسبوع اللي بعده" scroll={false}>
          <ChevronLeft size={16} />
        </Link>
      )}
    </div>
  );
}

type Shift = PersonWeek["days"][number]["shifts"][number];
type Editing = { shift: Shift | null; day: string };

/** The same page for the person and for whoever leads them, so both talk about the same numbers. */
export function PersonWeekView({ week, own }: { week: PersonWeek; own?: boolean }) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const today = cairoDay();
  const { correctable, customers } = week;
  return (
    <div className="split">
      <Block className="card pad stack">
        <div className="between">
          <h2>أيام الأسبوع</h2>
          {correctable && (
            <Button icon={ClockPlus} onClick={() => setEditing({ shift: null, day: today })}>
              ضيف وقت ناقص
            </Button>
          )}
        </div>
        {week.days
          .filter((d) => d.day <= today)
          .map((d) => (
            <div key={d.day} className={styles.day} data-empty={!d.shifts.length}>
              <strong>{formatWeekday(new Date(d.day))}</strong>
              <span className={styles.stretches}>
                {d.shifts.map((s) => (
                  <Stretch
                    key={s.id}
                    shift={s}
                    onEdit={correctable ? () => setEditing({ shift: s, day: d.day }) : undefined}
                  />
                ))}
                {d.away && <Chip tone="info">إجازة</Chip>}
                {!d.shifts.length && !d.away && <small>مفيش وقت متسجّل</small>}
              </span>
              <strong>{d.ms > 0 && formatSpan(d.ms)}</strong>
            </div>
          ))}
      </Block>
      <Block className="card pad stack">
        <h2>الوقت راح فين</h2>
        {customers.map((c) => (
          <div key={c.id} className={styles.spent}>
            <div className="between">
              <Link className="link" href={`/customers/${c.id}`}>
                {c.name}
              </Link>
              <strong>{formatSpan(c.ms)}</strong>
            </div>
            <div className="bar">
              <i style={{ width: `${(c.ms / Math.max(week.timed, 1)) * 100}%` }} />
            </div>
            {c.tasks.length > 0 && (
              <ul>
                {c.tasks.map((t) => (
                  <li key={t.title}>
                    {t.title} · {formatSpan(t.ms)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
        {!customers.length && (
          <EmptyState icon={Timer} title="العدّاد ما اشتغلش">
            بيبدأ من ملف العميل أو من قايمة المهمة.
          </EmptyState>
        )}
      </Block>
      <CorrectDialog editing={editing} close={() => setEditing(null)} userId={week.person.id} own={own} today={today} />
    </div>
  );
}

function Stretch({ shift, onEdit }: { shift: Shift; onEdit?: () => void }) {
  const text = (
    <>
      {formatTime(new Date(shift.startedAt))} – {shift.endedAt ? formatTime(new Date(shift.endedAt)) : "دلوقتي"}
      {shift.forgotten && <Chip tone="warn">ما سجّلش انصراف</Chip>}
      {shift.correctedBy && <small>عدّله {shift.correctedBy}</small>}
    </>
  );
  return onEdit ? (
    <button type="button" className={styles.stretch} onClick={onEdit} title="عدّل">
      {text}
      <Pencil size={13} />
    </button>
  ) : (
    <span className={styles.stretch}>{text}</span>
  );
}

type CorrectProps = {
  editing: Editing | null;
  close: () => void;
  userId: string;
  own?: boolean /** nobody is told about their own correction */;
  today: string;
};
function CorrectDialog({ editing, close, userId, own, today }: CorrectProps) {
  const { run, busy, toast } = useRun();
  // What was open stays on screen while the dialog leaves.
  const [last, setLast] = useState<Editing | null>(null);
  if (editing && editing !== last) setLast(editing);
  const shown = editing ?? last;
  const shift = shown?.shift ?? null;
  const reasonOf = (form: HTMLFormElement) => String(new FormData(form).get("reason"));
  const done = (message: string) => () => {
    toast(message);
    close();
  };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const get = (key: string) => String(data.get(key));
    run(
      () =>
        correct({
          userId,
          shiftId: shift?.id ?? null,
          day: get("day"),
          from: get("from"),
          to: get("to"),
          reason: get("reason"),
        }),
      done(own ? "الوقت اتصحّح" : "الوقت اتصحّح، وصاحبه وصله إشعار"),
    );
  };
  return (
    <Dialog
      open={editing !== null}
      onOpenChange={close}
      icon={shift?.forgotten ? ClockAlert : ClockPlus}
      width={440}
      title={shift ? "صحّح الوقت" : "ضيف وقت ناقص"}
      note={own ? "التعديل بيتسجّل باسمك" : "التعديل بيتسجّل باسمك، وبيوصل لصاحبه"}
      footer={
        <>
          {shift && (
            <Button
              icon={Trash2}
              disabled={busy}
              onClick={(e) => {
                const form = document.getElementById("correct") as HTMLFormElement;
                const field = form.elements.namedItem("reason") as HTMLInputElement;
                e.preventDefault();
                if (field.reportValidity()) {
                  run(() => remove({ shiftId: shift.id, reason: reasonOf(form) }), done("الوقت اتشال"));
                }
              }}
            >
              شيله
            </Button>
          )}
          <span className="gap" />
          <Button type="submit" form="correct" primary disabled={busy}>
            احفظ
          </Button>
        </>
      }
    >
      <form key={shift?.id ?? shown?.day} id="correct" className="body" onSubmit={submit}>
        <Field label="اليوم">
          <Input type="date" name="day" required max={today} defaultValue={shown?.day} />
        </Field>
        <div className="g2">
          <Field label="من الساعة">
            <Input
              type="time"
              name="from"
              required
              defaultValue={shift ? cairoTime(new Date(shift.startedAt)) : "09:00"}
            />
          </Field>
          <Field label="لحد الساعة">
            <Input
              type="time"
              name="to"
              required
              defaultValue={shift?.endedAt ? cairoTime(new Date(shift.endedAt)) : shift ? "" : "17:00"}
            />
          </Field>
        </div>
        <Field label="السبب">
          <Input name="reason" required minLength={3} maxLength={200} placeholder="مثلًا: نسي يسجّل وهو ماشي" />
        </Field>
        <small>لو خلّص بعد نص الليل، اكتب الساعة عادي والسيستم هيحسبها اليوم اللي بعده.</small>
      </form>
    </Dialog>
  );
}
