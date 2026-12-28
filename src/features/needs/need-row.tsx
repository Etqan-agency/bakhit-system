"use client";
import {
  AlarmClock,
  Bell,
  Check,
  CircleHelp,
  ListChecks,
  type LucideIcon,
  Megaphone,
  Reply,
  TriangleAlert,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { timeAgo } from "@/lib/dates";
import { type Need, NOTE_KIND, type NoteKind } from "@/lib/needs";
import { Dialog } from "@/ui/overlays";
import { Button, Pit, Textarea } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { ack, answer, doneReminder, seen } from "./actions";
import { Later } from "./later";
import styles from "./needs.module.css";

const NOTE_ICON: Record<NoteKind, LucideIcon> = { task: ListChecks, alert: TriangleAlert, question: CircleHelp };
const ICON = { notice: Bell, reminder: AlarmClock, announcement: Megaphone };
const DONE = { notice: "شفتها", reminder: "تم", announcement: "اطّلعت", note: "تم" };

/** One thing that waits for this person, with what settles it and "لاحقًا" */
export function NeedRow({ need, onLeave }: { need: Need; onLeave?: () => void }) {
  const { run, busy, toast } = useRun();
  const [open, setOpen] = useState(false);
  const settle = () =>
    run(() => {
      if (need.kind === "notice") return seen(need.id);
      if (need.kind === "reminder") return doneReminder(need.id);
      if (need.kind === "announcement") return ack(need.id);
      return answer({ id: need.id, reply: "" });
    });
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
        <small suppressHydrationWarning>
          {[note && `${NOTE_KIND[note]} من ${need.by}`, need.customer?.name, timeAgo(new Date(need.at))]
            .filter(Boolean)
            .join(" · ")}
        </small>
      </Link>
      <div className={styles.acts}>
        {note && (
          <Button icon={Reply} disabled={busy} onClick={() => setOpen(true)}>
            رد
          </Button>
        )}
        {note !== "question" && (
          <Button icon={Check} disabled={busy} onClick={settle}>
            {DONE[need.kind]}
          </Button>
        )}
        <Later itemKey={need.key} title={need.title} />
      </div>
      <Dialog
        open={open}
        onOpenChange={setOpen}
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
                setOpen(false);
                toast(`الرد وصل لـ ${need.by}`);
              },
            );
          }}
        >
          <p>{need.title}</p>
          <Textarea name="reply" aria-label="الرد" required maxLength={1000} rows={3} />
        </form>
      </Dialog>
    </div>
  );
}
