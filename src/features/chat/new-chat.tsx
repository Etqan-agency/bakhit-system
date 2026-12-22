"use client";
import { MessageSquarePlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { normalizeArabic } from "@/lib/arabic";
import { PRESENCE } from "@/lib/needs";
import type { Colleague } from "@/server/domain/chat";
import { Keys } from "@/ui/interactive";
import { Dialog } from "@/ui/overlays";
import { Face } from "@/ui/presence";
import { Button, Field, Input, SearchInput, Skeleton } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { keepGroup, people as loadPeople, talkTo } from "./actions";
import styles from "./chat.module.css";

export type Group = { id: string; name: string; members: string[] };
type Props = { open: boolean; close: () => void; mayGroup: boolean /** to change one that exists */; group?: Group };

/** A private talk with a colleague, or a group. Only the general manager opens groups (BR-16). */
export function NewChat({ open, close, mayGroup, group }: Props) {
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      icon={MessageSquarePlus}
      width={460}
      title={group ? "تعديل المجموعة" : "محادثة جديدة"}
    >
      <Start close={close} mayGroup={mayGroup} group={group} />
    </Dialog>
  );
}

function Start({ close, mayGroup, group }: Omit<Props, "open">) {
  const router = useRouter();
  const { run, busy, toast } = useRun();
  const [people, setPeople] = useState<Colleague[] | null>(null);
  const [kind, setKind] = useState<"direct" | "group">(group ? "group" : "direct");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string[]>(group?.members ?? []);
  useEffect(() => {
    loadPeople(null).then(
      (r) => setPeople(r.ok ? r.data : []),
      () => setPeople([]),
    );
  }, []);
  const needle = normalizeArabic(query);
  const found = people?.filter((p) => normalizeArabic(`${p.name} ${p.department ?? ""}`).includes(needle));
  const go = (roomId: string) => {
    close();
    router.push(`/chat/${roomId}`);
  };
  const toggle = (id: string) => setPicked((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  return (
    <form
      className="body"
      style={{ paddingBottom: 16 }}
      onSubmit={(e) => {
        e.preventDefault();
        if (kind !== "group") return;
        const name = String(new FormData(e.currentTarget).get("name"));
        const userIds = picked.filter((id) => people?.some((p) => p.id === id));
        run(
          () => keepGroup({ id: group?.id, name, userIds }),
          (id) => {
            toast(group ? "المجموعة اتعدّلت" : "المجموعة جاهزة");
            go(id);
          },
        );
      }}
    >
      {mayGroup && !group && (
        <Keys
          label="نوع المحادثة"
          value={kind}
          onChange={setKind}
          options={[
            ["direct", "مع زميل"],
            ["group", "مجموعة"],
          ]}
        />
      )}
      {kind === "group" && (
        <Field label="اسم المجموعة">
          <Input name="name" required minLength={2} maxLength={60} defaultValue={group?.name} />
        </Field>
      )}
      <SearchInput placeholder="اسم الزميل أو القسم" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className={styles.people}>
        {!found && [1, 2, 3].map((i) => <Skeleton key={i} height={40} />)}
        {found?.map((p) => (
          <button
            key={p.id}
            type="button"
            className="hit"
            disabled={busy}
            aria-pressed={kind === "group" ? picked.includes(p.id) : undefined}
            onClick={() => (kind === "group" ? toggle(p.id) : run(() => talkTo(p.id), go))}
          >
            <Face name={p.name} presence={p.presence} />
            <span className="duo">
              <strong>{p.name}</strong>
              <small>{[p.department, PRESENCE[p.presence]].filter(Boolean).join(" · ")}</small>
            </span>
            {kind === "group" && <span className={styles.tick}>{picked.includes(p.id) ? "✓" : ""}</span>}
          </button>
        ))}
        {found && !found.length && <p className={styles.nothing}>مفيش زميل بالاسم ده.</p>}
      </div>
      {kind === "group" && (
        <Button type="submit" primary wide disabled={busy || !picked.length}>
          {group ? "احفظ" : "افتح المجموعة"}
        </Button>
      )}
    </form>
  );
}
