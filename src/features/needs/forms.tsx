"use client";
import { AlarmClock, StickyNote } from "lucide-react";
import { useState } from "react";
import { cairoDay } from "@/lib/dates";
import { NOTE_KIND, type NoteKind, REMIND, type Remind, remindDay } from "@/lib/needs";
import { Dialog } from "@/ui/overlays";
import { Button, Field, Input, Select, Textarea } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { note, remind } from "./actions";

const WHEN = Object.entries(REMIND) as [Remind, string][];
/** The day chosen in `RemindWhen`, YYYY-MM-DD */
export const chosenDay = (form: FormData): string => {
  const when = String(form.get("when"));
  return when in REMIND ? remindDay(when as Remind) : String(form.get("day") ?? "");
};
export function RemindWhen() {
  const [other, setOther] = useState(false);
  return (
    <>
      <fieldset className="fieldset">
        <legend>إمتى؟</legend>
        <div className="checks">
          {WHEN.map(([key, label], i) => (
            <label key={key}>
              <input type="radio" name="when" value={key} defaultChecked={i === 0} onChange={() => setOther(false)} />
              {label}
            </label>
          ))}
          <label>
            <input type="radio" name="when" value="other" onChange={() => setOther(true)} />
            يوم تاني
          </label>
        </div>
      </fieldset>
      {other && (
        <Field label="اليوم">
          <Input type="date" name="day" min={remindDay("tomorrow", cairoDay())} required />
        </Field>
      )}
    </>
  );
}

type Props = { open: boolean; close: () => void; customer: { id: string; name: string } };

/** "ذكّرني": the customer comes back to the bell and the board that morning. Only for whoever asked. */
export function RemindDialog({ open, close, customer }: Props) {
  const { run, busy, toast } = useRun();
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      icon={AlarmClock}
      width={440}
      title="ذكّرني"
      note={customer.name}
      footer={
        <Button type="submit" form="remind" primary disabled={busy}>
          فكّرني
        </Button>
      }
    >
      <form
        id="remind"
        className="body"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          run(
            () => remind({ customerId: customer.id, day: chosenDay(data), note: String(data.get("note")) }),
            () => {
              toast("هفكّرك الصبح يومها");
              close();
            },
          );
        }}
      >
        <RemindWhen />
        <Field label="بإيه؟ (اختياري)">
          <Input name="note" maxLength={200} placeholder="أسأله عن رد شريكه" />
        </Field>
      </form>
    </Dialog>
  );
}

/** BR-17: only colleagues ever read it. */
export function NoteDialog({
  open,
  close,
  customer,
  people,
}: Props & { people: (readonly [id: string, name: string])[] }) {
  const { run, busy, toast } = useRun();
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      icon={StickyNote}
      width={460}
      title="ملاحظة لموظف"
      note={`${customer.name} · العميل مش بيشوفها`}
      footer={
        <Button type="submit" form="note" primary disabled={busy || !people.length}>
          ابعت
        </Button>
      }
    >
      <form
        id="note"
        className="body"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const get = (key: string) => String(data.get(key) ?? "");
          run(
            () =>
              note({ customerId: customer.id, toUserId: get("to"), kind: get("kind") as NoteKind, body: get("body") }),
            () => {
              toast("الملاحظة وصلت للوحته");
              close();
            },
          );
        }}
      >
        {people.length ? (
          <>
            <div className="g2">
              <Field label="لمين">
                <Select name="to" label="لمين" options={people} />
              </Field>
              <Field label="نوعها">
                <Select
                  name="kind"
                  label="نوعها"
                  options={Object.entries(NOTE_KIND) as [NoteKind, string][]}
                  defaultValue="task"
                />
              </Field>
            </div>
            <Textarea
              name="body"
              aria-label="الملاحظة"
              placeholder="بتظهر فورًا في الجرس ولوحته، ويقدر يرد عليها"
              required
              maxLength={1000}
              rows={3}
            />
          </>
        ) : (
          <p className="muted">مفيش مسؤول غيرك عن العميل ده. أسنده لحد الأول.</p>
        )}
      </form>
    </Dialog>
  );
}
