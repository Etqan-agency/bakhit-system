"use client";
import { FileText, Pencil } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { LeftChip } from "@/features/accounts/renewal";
import { Due } from "@/features/operations/tasks";
import { formatDay } from "@/lib/dates";
import { STAGE } from "@/lib/labels";
import { PRESENCE } from "@/lib/needs";
import type { Conversation, RoomDetails } from "@/server/domain/chat";
import { Drawer } from "@/ui/overlays";
import { Face } from "@/ui/presence";
import { Button, Chip, Skeleton } from "@/ui/primitives";
import { details as load } from "./actions";
import styles from "./chat.module.css";
import { NewChat } from "./new-chat";

type Props = { talk: Conversation; open: boolean; close: () => void };

export function DetailsDrawer({ talk, open, close }: Props) {
  const [found, setFound] = useState<RoomDetails | null>(null);
  const [editing, setEditing] = useState(false);
  // Again with every new version of the talk: a message may have brought a file or a member.
  useEffect(() => {
    if (!open) return;
    let gone = false;
    load(talk.id).then(
      (r) => !gone && r.ok && setFound(r.data),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [open, talk]);
  const customer = found?.customer;
  return (
    <>
      <Drawer open={open} onOpenChange={close} title="تفاصيل المحادثة" note={talk.title}>
        {!found && [1, 2, 3, 4].map((i) => <Skeleton key={i} height={44} />)}
        {customer && (
          <section className="stack">
            <div className="between">
              <span className="row">
                <Chip>{STAGE[customer.stage]}</Chip>
                {customer.daysLeft !== null && <LeftChip left={customer.daysLeft} urgency={customer.urgency} />}
              </span>
              <Link className="link" href={`/customers/${customer.id}`}>
                ملف العميل
              </Link>
            </div>
            <div className="fact">
              <small>الخطوة التالية</small>
              <strong>{customer.nextStep}</strong>
            </div>
            {customer.tasks.length > 0 && (
              <>
                <h2>
                  مهام مفتوحة <small className="num">{customer.openTasks}</small>
                </h2>
                {customer.tasks.map((t) => (
                  <div key={t.id} className="between">
                    <span>{t.title}</span>
                    <Due day={t.dueOn} />
                  </div>
                ))}
              </>
            )}
          </section>
        )}
        {found && (
          <section className="stack">
            <div className="between">
              <h2>
                الأعضاء <small className="num">{found.members.length}</small>
              </h2>
              {found.canEdit && (
                <Button
                  icon={Pencil}
                  onClick={() => {
                    close();
                    setEditing(true);
                  }}
                >
                  عدّل
                </Button>
              )}
            </div>
            {found.members.map((m) => (
              <div key={m.id} className="row">
                <Face name={m.name} presence={m.presence} />
                <span className="duo">
                  <strong>{m.name}</strong>
                  <small>{m.readOnly ? "مسؤول سابق، بيقرا بس" : m.roles.join("، ") || PRESENCE[m.presence]}</small>
                </span>
              </div>
            ))}
            {!found.members.length && <small>لسه مفيش مسؤول عن العميل ده.</small>}
          </section>
        )}
        {found && found.files.length > 0 && (
          <section className="stack">
            <h2>الملفات</h2>
            <div className="rows">
              {found.files.map((f) => (
                <a key={f.id} className="searchline" href={`/api/files/${f.id}`} target="_blank" rel="noreferrer">
                  <FileText size={16} />
                  <span className="duo">
                    <strong className={styles.clip}>
                      <bdi>{f.name}</bdi>
                    </strong>
                    <small>
                      {f.by} · {formatDay(new Date(f.at))}
                    </small>
                  </span>
                </a>
              ))}
            </div>
          </section>
        )}
      </Drawer>
      {found?.canEdit && (
        <NewChat
          open={editing}
          close={() => setEditing(false)}
          mayGroup
          group={{ id: talk.id, name: talk.title, members: talk.people.map((p) => p.id) }}
        />
      )}
    </>
  );
}
