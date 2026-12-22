"use client";
import {
  AlarmClock,
  Bell,
  Check,
  CircleHelp,
  Clock,
  ListChecks,
  type LucideIcon,
  Megaphone,
  Reply,
  Sunrise,
  TriangleAlert,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { timeAgo } from "@/lib/dates";
import { type Need, NOTE_KIND, type NoteKind, SNOOZE, snoozeUntil } from "@/lib/needs";
import { Menu } from "@/ui/menu";
import { Dialog } from "@/ui/overlays";
import { Button, Field, Input, Pit, Textarea } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { ack, answer, doneReminder, putOff, seen } from "./actions";
import styles from "./needs.module.css";

const NOTE_ICON: Record<NoteKind, LucideIcon> = { task: ListChecks, alert: TriangleAlert, question: CircleHelp };
const ICON = { notice: Bell, reminder: AlarmClock, announcement: Megaphone };
const DONE = { notice: "شفتها", reminder: "تم", announcement: "اطّلعت", note: "تم" };

/** One thing that waits for this person, with what settles it and "لاحقًا" */
export function NeedRow({ need, onLeave }: { need: Need; onLeave?: () => void }) {
  const { run, busy, toast } = useRun();
  const [open, setOpen] = useState<"reply" | "later" | null>(null);
  const settle = () =>
    run(() => {
      if (need.kind === "notice") return seen(need.id);
      if (need.kind === "reminder") return doneReminder(need.id);
      if (need.kind === "announcement") return ack(need.id);
      return answer({ id: need.id, reply: "" });
    });
  const later = (until: Date, then?: () => void) =>
    run(
      () => putOff({ key: need.key, until: until.toISOString() }),
      () => {
        toast("هترجعلك في وقتها");
        then?.();
      },
    );
  const { note } = need;
  return (
    <div className={styles.need} data-important={need.important}>
      <Pit icon={need.kind === "note" ? NOTE_ICON[note ?? "task"] : ICON[need.kind]} />
      <Link
        href={need.href}
        onClick={() => {
          onLeave?.();
          // Going there is seeing it. The rest waits for an answer.
          if (need.kind === "notice") settle();
        }}
      >
        <p>{need.title}</p>
        <small>
          {[note && `${NOTE_KIND[note]} من ${need.by}`, need.customer?.name, timeAgo(new Date(need.at))]
            .filter(Boolean)
            .join(" · ")}
        </small>
      </Link>
      <div className={styles.acts}>
        {note && (
          <Button icon={Reply} disabled={busy} onClick={() => setOpen("reply")}>
            رد
          </Button>
        )}
        {note !== "question" && (
          <Button icon={Check} disabled={busy} onClick={settle}>
            {DONE[need.kind]}
          </Button>
        )}
        <Menu
          label={`لاحقًا: ${need.title}`}
          items={[
            { label: SNOOZE.hour, icon: Clock, onSelect: () => later(snoozeUntil("hour")) },
            { label: SNOOZE.tomorrow, icon: Sunrise, onSelect: () => later(snoozeUntil("tomorrow")) },
            { label: "وقت تختاره", icon: AlarmClock, onSelect: () => setOpen("later") },
          ]}
        />
      </div>
      <Dialog
        open={open === "reply"}
        onOpenChange={() => setOpen(null)}
        icon={Reply}
        width={440}
        title={`رد على ${need.by}`}
        note={need.customer?.name}
        footer={
          <Button type="submit" form={`reply-${need.id}`} primary disabled={busy}>
            ابعت الرد
          </Button>
        }
      >
        <form
          id={`reply-${need.id}`}
          className="body"
          onSubmit={(e) => {
            e.preventDefault();
            const reply = String(new FormData(e.currentTarget).get("reply"));
            run(
              () => answer({ id: need.id, reply }),
              () => {
                setOpen(null);
                toast(`الرد وصل لـ ${need.by}`);
              },
            );
          }}
        >
          <p>{need.title}</p>
          <Textarea name="reply" aria-label="الرد" required maxLength={1000} rows={3} />
        </form>
      </Dialog>
      <Dialog
        open={open === "later"}
        onOpenChange={() => setOpen(null)}
        icon={AlarmClock}
        width={380}
        title="ترجعلك إمتى؟"
        footer={
          <Button type="submit" form={`later-${need.id}`} primary disabled={busy}>
            أجّلها
          </Button>
        }
      >
        <form
          id={`later-${need.id}`}
          className="body"
          onSubmit={(e) => {
            e.preventDefault();
            later(new Date(String(new FormData(e.currentTarget).get("until"))), () => setOpen(null));
          }}
        >
          <Field label="اليوم والساعة">
            <Input type="datetime-local" name="until" required />
          </Field>
        </form>
      </Dialog>
    </div>
  );
}
