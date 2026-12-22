"use client";
import { Check, StickyNote } from "lucide-react";
import Link from "next/link";
import { timeAgo } from "@/lib/dates";
import type { notesFor } from "@/server/domain/customer-file";
import { Button, Pit } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { doneNote } from "./actions";

export function BoardNotes({ notes }: { notes: Awaited<ReturnType<typeof notesFor>> }) {
  const { run, busy } = useRun();
  return (
    <>
      <h2>ملاحظات ليك من الإدارة</h2>
      {notes.map((n) => (
        <div key={n.id} className="stat-row wrap">
          <Pit icon={StickyNote} />
          <span className="duo">
            <strong>{n.body}</strong>
            <small>
              {n.from} ·{" "}
              <Link className="link" href={`/customers/${n.customerId}`}>
                {n.customer}
              </Link>{" "}
              · {timeAgo(n.at)}
            </small>
          </span>
          <Button icon={Check} disabled={busy} onClick={() => run(() => doneNote(n.id))}>
            تم
          </Button>
        </div>
      ))}
    </>
  );
}
