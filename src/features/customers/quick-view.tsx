"use client";
import { ArrowDown, ArrowUp, FolderOpen } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { SLOT } from "@/lib/labels";
import type { CustomerFile, StoryEntry } from "@/server/domain/customer-file";
import { Drawer } from "@/ui/overlays";
import { EmptyState, IconButton, Skeleton } from "@/ui/primitives";
import { quickView } from "./actions";
import { Reach, StageChip, Story } from "./bits";
import styles from "./customers.module.css";
import { UpdateForm } from "./update-form";

type Loaded = { id: string; view: { file: CustomerFile; story: StoryEntry[] } | null };
type Props = {
  /** in the order of the table, for the arrows */
  ids: string[];
  id: string | null;
  show: (id: string | null) => void;
  /** changes whenever the list was refreshed, so the open file is refreshed with it */
  version: unknown;
};

export function QuickView({ ids, id, show, version }: Props) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const wanted = useRef<string | null>(null);
  // Kept while the drawer slides out, when `id` is already null.
  const current = loaded && (id === null || loaded.id === id) ? loaded : null;

  const load = useCallback(async (next: string) => {
    wanted.current = next;
    const result = await quickView(next).catch(() => null);
    // Holding an arrow key asks for many; only the last one matters.
    if (wanted.current === next) setLoaded({ id: next, view: result?.ok ? result.data : null });
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is the signal to load again
  useEffect(() => {
    if (id) load(id);
  }, [id, load, version]);

  const at = id ? ids.indexOf(id) : -1;
  const previous = ids[at - 1];
  const following = at >= 0 ? ids[at + 1] : undefined;
  useEffect(() => {
    if (!id) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as Element).closest("input, textarea, select")) return;
      const next = e.key === "ArrowDown" ? following : e.key === "ArrowUp" ? previous : undefined;
      if (!next) return;
      e.preventDefault();
      show(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [id, previous, following, show]);

  const file = current?.view?.file;
  return (
    <Drawer
      open={id !== null}
      onOpenChange={() => show(null)}
      title={file?.name ?? "ملف العميل"}
      note={file?.deal?.plan ?? undefined}
      footer={
        <>
          <Link className="btn primary" href={`/customers/${id}`}>
            <FolderOpen size={15} />
            الملف الكامل
          </Link>
          <span className="gap" />
          <IconButton
            icon={ArrowUp}
            label="العميل اللي قبله"
            disabled={!previous}
            onClick={() => previous && show(previous)}
          />
          <IconButton
            icon={ArrowDown}
            label="العميل اللي بعده"
            disabled={!following}
            onClick={() => following && show(following)}
          />
        </>
      }
    >
      {file ? (
        <div className="stack" style={{ gap: 16 }}>
          <div className={styles.next}>
            <StageChip stage={file.stage} />
            <strong style={{ marginTop: 6 }}>{file.nextStep}</strong>
          </div>
          {file.primary && <Reach contact={file.primary} />}
          <div className="stack">
            {file.slots
              .filter((s) => s.owner)
              .map((s) => (
                <div key={s.slot} className="between">
                  <small>{SLOT[s.slot]}</small>
                  <span>{s.owner?.name}</span>
                </div>
              ))}
          </div>
          {file.abilities.update && <UpdateForm key={file.id} customerId={file.id} />}
          <h2>آخر اللي حصل</h2>
          <Story entries={current?.view?.story ?? []} />
        </div>
      ) : current ? (
        <EmptyState title="الملف ما فتحش">ممكن يكون اتنقل من عندك. اقفل وحدّث الصفحة.</EmptyState>
      ) : (
        <div className="stack" aria-busy>
          <Skeleton height={64} />
          <Skeleton height={40} />
          <Skeleton height={90} />
          <Skeleton height={150} />
        </div>
      )}
    </Drawer>
  );
}
