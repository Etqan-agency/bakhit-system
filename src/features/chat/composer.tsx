"use client";
import { Paperclip, Send, X } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { normalizeArabic } from "@/lib/arabic";
import { mentionedIn, mentionQuery } from "@/lib/chat";
import type { Result } from "@/server/action";
import type { Conversation } from "@/server/domain/chat";
import { Face } from "@/ui/presence";
import { Button, IconButton } from "@/ui/primitives";
import { useReload } from "@/ui/use-reload";
import { useRun } from "@/ui/use-run";
import { edit, send } from "./actions";
import styles from "./chat.module.css";

const SUGGESTED = 6;
type Person = { id: string; name: string };
type Props = {
  roomId: string;
  people: Conversation["people"];
  label: string;
  replyToId?: string;
  onSent?: () => void;
  /** Esc. What is written is only dropped where a sent message is being changed: that one is still there. */
  onCancel?: () => void;
  /** a message that was sent already: this writes it again. `again`: everyone may be asked to look once more. */
  editing?: { id: string; body: string; called: Person[]; hasFiles: boolean; again: boolean };
  /** shown in the conversation until the real one arrives */
  onSending?: (body: string) => void;
};

/** Enter sends, Shift+Enter starts a line, @ calls a colleague. */
export function Composer({ roomId, people, label, replyToId, editing, onCancel, onSent, onSending }: Props) {
  const reload = useReload();
  const { run, busy } = useRun();
  const [body, setBody] = useState(editing?.body ?? "");
  const [again, setAgain] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [asking, setAsking] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
  // Whoever chose to change a message, or to answer one, goes on writing in it.
  const changing = editing !== undefined;
  const asked = changing || replyToId !== undefined;
  useEffect(() => {
    const el = area.current;
    if (!asked || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    el.form?.scrollIntoView({ block: "nearest" });
  }, [asked]);
  const empty = !body.trim() && !files.length && !editing?.hasFiles;
  // Words follow each other without waiting. Files and changes finish first.
  const stuck = busy && (files.length > 0 || changing);
  /** what did not go through and is in the field again */
  const returned = useRef("");
  const waiting = useRef(0);
  const needle = asking === null ? null : normalizeArabic(asking);
  const suggested =
    needle === null
      ? []
      : people
          .filter((p) =>
            normalizeArabic(p.name)
              .split(" ")
              .some((_, i, words) => words.slice(i).join(" ").startsWith(needle)),
          )
          .slice(0, SUGGESTED);

  const track = () => {
    const el = area.current;
    if (!el) return;
    setAsking(mentionQuery(el.value, el.selectionStart));
    setAt(0);
  };
  const call = (name: string) => {
    const el = area.current;
    if (!el) return;
    const before = el.value.slice(0, el.selectionStart).replace(/@[^@]*$/, `@${name} `);
    setBody(before + el.value.slice(el.selectionStart));
    setAsking(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(before.length, before.length);
    });
  };
  const submit = () => {
    const text = body.trim();
    if (stuck || empty) return;
    if (editing) {
      // Someone who was called in it stays called, also when they no longer read this room.
      const mentions = mentionedIn(text, [...people, ...editing.called]);
      return run(() => edit({ id: editing.id, body: text, mentions, again }), onSent);
    }
    const message = { body: text, mentions: mentionedIn(text, people), replyToId: replyToId ?? null };
    // Cleared here and not inside `run`: there it would wait for the server, and what is typed meanwhile would be
    // glued to what was just sent.
    if (!files.length) {
      setBody("");
      returned.current = "";
    }
    const withFiles = files.length > 0;
    waiting.current++;
    const deliver = async (): Promise<Result<unknown>> => {
      if (!withFiles) {
        onSending?.(text);
        // Nothing written is lost when it did not go through, also when there was no answer at all.
        // Several come back in the order they were written, before what is being typed. Each ends its line, also when
        // nothing follows yet: whoever is about to type the next one would write it onto the end of this one.
        const back = () => {
          const before = returned.current;
          const all = before ? `${before}\n${text}` : text;
          returned.current = all;
          setBody((now) => {
            if (before && now.startsWith(before)) return all + now.slice(before.length);
            return `${text}\n${now.trim() ? now : ""}`;
          });
        };
        try {
          const result = await send({ ...message, roomId });
          if (!result.ok) back();
          return result;
        } catch (error) {
          back();
          throw error;
        }
      }
      for (const [i, file] of files.entries()) {
        const form = new FormData();
        form.set("file", file);
        form.set("message", JSON.stringify(i ? { ...message, body: "", mentions: [] } : message));
        const response = await fetch(`/api/chat/${roomId}`, { method: "POST", body: form }).catch(() => null);
        if (!response?.ok) {
          const { error } = (await response?.json().catch(() => null)) ?? {};
          setFiles(files.slice(i));
          if (i) reload();
          return { ok: false, error: `${file.name}: ${error ?? "ما اترفعش. جرّب تاني."}` };
        }
        if (!i) setBody("");
      }
      setFiles([]);
      await reload();
      return { ok: true, data: undefined };
    };
    run(
      () => deliver().finally(() => waiting.current--),
      // Not while another one is under way or half written: whoever shows this field may take it away now.
      () => {
        if (!waiting.current && (withFiles || !area.current?.value.trim())) onSent?.();
      },
    );
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const chosen = suggested[at];
    if (chosen) {
      const move = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (move) {
        e.preventDefault();
        return setAt((i) => (i + move + suggested.length) % suggested.length);
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        return call(chosen.name);
      }
      if (e.key === "Escape") return setAsking(null);
    }
    if (e.key === "Escape" && onCancel && (editing || (empty && !waiting.current))) return onCancel();
    // A phone keyboard has no Shift+Enter, so there Enter stays a new line.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia("(pointer: fine)").matches) {
      e.preventDefault();
      submit();
    }
  };
  return (
    <form
      className={styles.composer}
      data-composer
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {suggested.length > 0 && (
        <div className={styles.suggest} role="listbox" aria-label="تشاور لمين">
          {suggested.map((p, i) => (
            <button
              key={p.id}
              type="button"
              role="option"
              className="hit"
              aria-selected={i === at}
              onPointerMove={() => setAt(i)}
              // Before the text loses the cursor
              onPointerDown={(e) => {
                e.preventDefault();
                call(p.name);
              }}
            >
              <Face name={p.name} presence={p.presence} />
              <strong>{p.name}</strong>
            </button>
          ))}
        </div>
      )}
      {files.length > 0 && (
        <div className="checks">
          {files.map((f, i) => (
            <span key={`${f.name}${f.size}`} className={styles.pending}>
              <bdi className={styles.clip}>{f.name}</bdi>
              <button
                type="button"
                aria-label={`شيل ${f.name}`}
                onClick={() => setFiles((all) => all.filter((_, j) => j !== i))}
              >
                <X size={13} />
              </button>
            </span>
          ))}
        </div>
      )}
      {editing?.again && (
        <div className="checks">
          <label>
            <input type="checkbox" checked={again} onChange={(e) => setAgain(e.target.checked)} />
            خلّي الكل يطّلع عليه تاني
          </label>
        </div>
      )}
      <div className={styles.line}>
        {!editing && (
          <label className="btn icon file-pick" title="ارفق ملف">
            <Paperclip size={16} />
            <span className="sr-only">ارفق ملف</span>
            <input
              type="file"
              multiple
              disabled={busy}
              onChange={(e) => {
                // Read now: clearing the field below empties its list.
                const picked = [...(e.target.files ?? [])];
                setFiles((all) => [...all, ...picked]);
                e.target.value = "";
              }}
            />
          </label>
        )}
        <span className="input area-input">
          <textarea
            ref={area}
            rows={1}
            aria-label={label}
            placeholder={label}
            maxLength={4000}
            value={body}
            onChange={(e) => {
              setBody(e.target.value);
              track();
            }}
            onClick={track}
            onBlur={() => setAsking(null)}
            onKeyDown={onKeyDown}
          />
        </span>
        {editing ? (
          <>
            <Button onClick={onCancel}>إلغاء</Button>
            <Button type="submit" primary disabled={busy || empty}>
              احفظ
            </Button>
          </>
        ) : replyToId ? (
          <Button type="submit" primary disabled={stuck || empty}>
            رد
          </Button>
        ) : (
          <IconButton
            type="submit"
            icon={Send}
            label="ابعت"
            className={`primary ${styles.send}`}
            disabled={stuck || empty}
          />
        )}
      </div>
    </form>
  );
}
