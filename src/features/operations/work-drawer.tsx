"use client";
import { FolderOpen, Hand } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { claim } from "@/features/customers/actions";
import { StageChip } from "@/features/customers/bits";
import type { Result } from "@/server/action";
import { Drawer } from "@/ui/overlays";
import { Button, EmptyState, Skeleton } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { openWork } from "./actions";
import { Issues } from "./issues";
import styles from "./operations.module.css";
import { Tasks } from "./tasks";

type View = Awaited<ReturnType<typeof openWork>> extends Result<infer T> ? T : never;
type Props = {
  id: string | null;
  close: () => void;
  /** changes whenever the lists were refreshed, so the open customer is refreshed with them */
  version: unknown;
};
/** A customer as operations sees it: what is open, and nothing about calling them. That is the account manager's. */
export function WorkDrawer({ id, close, version }: Props) {
  const { run, busy, toast } = useRun();
  const [loaded, setLoaded] = useState<{ id: string; view: View } | null>(null);
  const wanted = useRef<string | null>(null);
  const load = useCallback(async (next: string) => {
    wanted.current = next;
    const result = await openWork(next).catch(() => null);
    if (wanted.current === next) setLoaded({ id: next, view: result?.ok ? result.data : null });
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is the signal to load again
  useEffect(() => {
    if (id) load(id);
  }, [id, load, version]);
  // Kept while the drawer slides out, when `id` is already null.
  const current = loaded && (id === null || loaded.id === id) ? loaded : null;
  const view = current?.view;
  const file = view?.file;
  return (
    <Drawer
      open={id !== null}
      onOpenChange={close}
      title={file?.name ?? "العميل"}
      note={file?.deal?.plan ?? undefined}
      footer={
        <Link className="btn primary" href={`/customers/${id}?tab=tasks`}>
          <FolderOpen size={15} />
          الملف الكامل
        </Link>
      }
    >
      {view && file ? (
        <div className="stack" style={{ gap: 20 }}>
          <div className={styles.next}>
            <StageChip stage={file.stage} />
            <strong>{file.nextStep}</strong>
            {file.slots.some((s) => s.slot === "operations" && s.claimable) && (
              <Button
                primary
                icon={Hand}
                disabled={busy}
                onClick={() =>
                  run(
                    () => claim({ customerId: file.id, slot: "operations" }),
                    () => toast(`${file.name} بقى معاك`),
                  )
                }
              >
                استلام
              </Button>
            )}
          </div>
          <Tasks key={`tasks-${file.id}`} file={file} tasks={view.tasks} templates={view.templates} />
          <Issues key={`issues-${file.id}`} file={file} issues={view.issues} specialists={view.specialists} />
        </div>
      ) : current ? (
        <EmptyState title="الملف ما فتحش">ممكن يكون اتنقل من عندك. اقفل وحدّث الصفحة.</EmptyState>
      ) : (
        <div className="stack" aria-busy>
          <Skeleton height={64} />
          <Skeleton height={180} />
          <Skeleton height={90} />
        </div>
      )}
    </Drawer>
  );
}
