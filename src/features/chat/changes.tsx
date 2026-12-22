"use client";
import { Ban, Pencil, Trash2 } from "lucide-react";
import type { Message } from "@/server/domain/chat";
import { Menu } from "@/ui/menu";
import { Dialog } from "@/ui/overlays";
import { Button } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { remove } from "./actions";
import styles from "./chat.module.css";

/** A message or a reply under one */
export type Said = Omit<Message, "replies">;
/** What is being changed right now, one thing at a time in the whole conversation */
export type Changes = { editing: string | null; edit: (id: string | null) => void; remove: (m: Said) => void };

export function MessageMenu({ message: m, changes }: { message: Said; changes: Changes }) {
  if (!m.canEdit && !m.canRemove) return null;
  const items = [
    { label: "عدّل", icon: Pencil, onSelect: () => changes.edit(m.id), on: m.canEdit },
    { label: "امسح", icon: Trash2, onSelect: () => changes.remove(m), on: m.canRemove },
  ];
  const what = m.body.slice(0, 40) || m.files[0]?.name;
  return (
    <span className={styles.more}>
      <Menu label={`خطوات: ${what}`} items={items.filter((i) => i.on)} />
    </span>
  );
}

/** What stands where a message was */
export const Gone = ({ message: m, announcement }: { message: Said; announcement?: boolean }) => (
  <p className={styles.gone}>
    <Ban size={13} />
    {announcement
      ? "الإعلان ده اتمسح"
      : m.removed === "management"
        ? "الإدارة مسحت الرسالة دي"
        : m.mine
          ? "مسحت الرسالة دي"
          : "الرسالة دي اتمسحت"}
  </p>
);

type RemoveProps = { message: Said | null; inCustomer: boolean; close: () => void };
export function RemoveDialog({ message: m, inCustomer, close }: RemoveProps) {
  const { run, busy, toast } = useRun();
  return (
    <Dialog
      open={m !== null}
      onOpenChange={close}
      icon={Trash2}
      width={420}
      title="تمسح الرسالة؟"
      note={m && !m.mine ? `كتبها ${m.wroteBy ?? m.author}` : undefined}
      footer={
        <>
          <Button onClick={close}>سيبها</Button>
          <span className="gap" />
          <Button
            primary
            icon={Trash2}
            disabled={busy}
            onClick={() =>
              m &&
              run(
                () => remove(m.id),
                () => {
                  toast("الرسالة اتمسحت");
                  close();
                },
              )
            }
          >
            امسحها
          </Button>
        </>
      }
    >
      <div className="body">
        {m && (
          <p className={`fact ${styles.quoted}`} dir="auto">
            {m.body || m.files.map((f) => f.name).join("، ")}
          </p>
        )}
        <p>
          الكلام{m && m.files.length > 0 && (inCustomer ? " والملف (من ملفات العميل كمان)" : " والملف")} هيتمسح عند الكل
          ومش هيرجع. هيفضل مكتوب مكانها إنها اتمسحت.
        </p>
      </div>
    </Dialog>
  );
}
