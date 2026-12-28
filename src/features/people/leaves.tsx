"use client";
import { CalendarOff, CalendarPlus, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { formatDay } from "@/lib/dates";
import { daysBetween } from "@/lib/journey";
import { days } from "@/lib/plural";
import type { LeaveRow } from "@/server/domain/leaves";
import { Dialog } from "@/ui/overlays";
import {
  ActionsHead,
  Avatar,
  Button,
  Chip,
  EmptyState,
  Field,
  IconButton,
  Input,
  Select,
  type Tone,
} from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { endLeave, giveLeave } from "./actions";
import styles from "./people.module.css";

type Person = { id: string; name: string; departmentId: string | null };
type Props = { people: Person[] /** whoever could stand in */; colleagues: Person[]; today: string };

export function LeaveButton({ people, colleagues, today }: Props) {
  const { run, busy, toast } = useRun();
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState("");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const person = people.find((p) => p.id === who);
  const substitutes = person ? colleagues.filter((c) => c.id !== who && c.departmentId === person.departmentId) : [];
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const input = {
      userId: who,
      startsOn: from,
      endsOn: to,
      substituteId: String(data.get("substitute") ?? ""),
      note: String(data.get("note")),
    };
    run(
      () => giveLeave(input),
      () => {
        setOpen(false);
        setWho("");
        toast(`اتسجّلت إجازة ${person?.name ?? ""}`);
      },
    );
  };
  return (
    <>
      <Button primary icon={CalendarPlus} onClick={() => setOpen(true)}>
        إجازة جديدة
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        icon={CalendarOff}
        width={520}
        title="إجازة جديدة"
        footer={
          <>
            <Button onClick={() => setOpen(false)}>إلغاء</Button>
            <span className="gap" />
            <Button type="submit" form="leave" primary disabled={busy}>
              سجّل الإجازة
            </Button>
          </>
        }
      >
        <form id="leave" className="body" onSubmit={submit}>
          <Field label="الموظف">
            <Select
              label="الموظف"
              required
              value={who}
              onChange={(e) => setWho(e.target.value)}
              options={[["", "اختار"], ...people.map((p) => [p.id, p.name] as const)]}
            />
          </Field>
          <div className="g2">
            <Field label="من يوم">
              <Input
                type="date"
                required
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  if (e.target.value > to) setTo(e.target.value);
                }}
              />
            </Field>
            <Field label="لحد يوم">
              <Input type="date" required min={from} value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
          </div>
          <Field label="البديل">
            <Select
              key={who}
              name="substitute"
              label="البديل"
              disabled={!who}
              options={[["", "من غير بديل"], ...substitutes.map((p) => [p.id, p.name] as const)]}
            />
          </Field>
          <Field label="ملاحظة (اختياري)">
            <Input name="note" maxLength={200} />
          </Field>
          <small>البديل بيشوف عملاء زميله وبيشتغل عليهم طول الإجازة، ومحدش هيتوزّع عليه جديد وهو غايب.</small>
        </form>
      </Dialog>
    </>
  );
}

const WHEN: Record<LeaveRow["when"], { label: string; tone?: Tone }> = {
  now: { label: "دلوقتي", tone: "warn" },
  next: { label: "جاية", tone: "info" },
  past: { label: "خلصت" },
};
export function Leaves({ rows }: { rows: LeaveRow[] }) {
  const { run, busy, toast } = useRun();
  if (!rows.length) {
    return (
      <EmptyState icon={CalendarOff} title="مفيش إجازات">
        سجّل إجازة، والتوزيع هيعدّي على صاحبها لوحده.
      </EmptyState>
    );
  }
  return (
    <table className="table">
      <thead>
        <tr>
          <th>الموظف</th>
          <th>الأيام</th>
          <th className="md">البديل</th>
          <th>الحالة</th>
          <ActionsHead />
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td>
              <span className="row">
                <Avatar name={r.person.name} />
                <span className="duo">
                  <strong>{r.person.name}</strong>
                  {r.note && <small className={styles.email}>{r.note}</small>}
                </span>
              </span>
            </td>
            <td>
              <span className="duo">
                {r.startsOn === r.endsOn
                  ? formatDay(new Date(r.startsOn))
                  : `${formatDay(new Date(r.startsOn))} لـ ${formatDay(new Date(r.endsOn))}`}
                <small>{days(daysBetween(r.startsOn, r.endsOn) + 1)}</small>
              </span>
            </td>
            <td className="md">{r.substitute ?? "—"}</td>
            <td>
              <Chip tone={WHEN[r.when].tone}>{WHEN[r.when].label}</Chip>
            </td>
            <td>
              {r.editable && (
                <IconButton
                  icon={X}
                  label={r.when === "now" ? `${r.person.name} رجع من الإجازة` : `إلغاء إجازة ${r.person.name}`}
                  disabled={busy}
                  onClick={() =>
                    run(
                      () => endLeave(r.id),
                      () => toast(r.when === "now" ? `${r.person.name} رجع الشغل` : "الإجازة اتلغت"),
                    )
                  }
                />
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
