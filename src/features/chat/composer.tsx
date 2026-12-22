"use client";
import { Paperclip, Send, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { type KeyboardEvent, useRef, useState } from "react";
import { normalizeArabic } from "@/lib/arabic";
import { mentionedIn, mentionQuery } from "@/lib/chat";
import type { Conversation } from "@/server/domain/chat";
import { Face } from "@/ui/presence";
import { Button, IconButton } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { send } from "./actions";
import styles from "./chat.module.css";

const SUGGESTED = 6;
type Props = {
  roomId: string;
  people: Conversation["people"];
  label: string;
  replyToId?: string;
  onSent?: () => void;
  /** shown in the conversation until the real one arrives */
  onSending?: (body: string) => void;
};

/** Enter sends, Shift+Enter starts a line, @ calls a colleague. */
export function Composer({ roomId, people, label, replyToId, onSent, onSending }: Props) {
  const router = useRouter();
  const { run, busy } = useRun();
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [asking, setAsking] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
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
    if (busy || (!text && !files.length)) return;
    const message = { body: text, mentions: mentionedIn(text, people), replyToId: replyToId ?? null };
    run(async () => {
      if (!files.length) {
        onSending?.(text);
        setBody("");
        const result = await send({ ...message, roomId });
        // Nothing written is lost when it did not go through.
        if (!result.ok) setBody(text);
        return result;
      }
      for (const [i, file] of files.entries()) {
        const form = new FormData();
        form.set("file", file);
        form.set("message", JSON.stringify(i ? { ...message, body: "", mentions: [] } : message));
        const response = await fetch(`/api/chat/${roomId}`, { method: "POST", body: form });
        if (!response.ok) {
          const { error } = (await response.json().catch(() => null)) ?? {};
          setFiles(files.slice(i));
          router.refresh();
          return { ok: false, error: `${file.name}: ${error ?? "ما اترفعش. جرّب تاني."}` };
        }
        if (!i) setBody("");
      }
      setFiles([]);
      router.refresh();
      return { ok: true, data: undefined };
    }, onSent);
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
    // A phone keyboard has no Shift+Enter, so there Enter stays a new line.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia("(pointer: fine)").matches) {
      e.preventDefault();
      submit();
    }
  };
  return (
    <form
      className={styles.composer}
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
      <div className={styles.line}>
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
        {replyToId ? (
          <Button type="submit" primary disabled={busy}>
            رد
          </Button>
        ) : (
          <IconButton
            type="submit"
            icon={Send}
            label="ابعت"
            className={`primary ${styles.send}`}
            disabled={busy || (!body.trim() && !files.length)}
          />
        )}
      </div>
    </form>
  );
}
