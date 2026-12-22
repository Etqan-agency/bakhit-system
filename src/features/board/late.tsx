"use client";
import { BellRing, Share2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { DEADLINE_KEYS, DEADLINES, type Deadline, formatWorkTime, workDays } from "@/lib/deadlines";
import { type Actor, can } from "@/lib/policy";
import type { Late } from "@/server/domain/deadlines";
import { Tabs } from "@/ui/interactive";
import { ActionsHead, Button, Chip, EmptyState } from "@/ui/primitives";
import styles from "./board.module.css";
import { NudgeDialog } from "./nudge";

export function LateTable({ user, late }: { user: Actor; late: Late[] }) {
  const [asked, setShow] = useState<Deadline | "all">("all");
  const [poke, setPoke] = useState<Late["owner"]>(null);
  const kinds = DEADLINE_KEYS.filter((k) => late.some((l) => l.kind === k));
  // The last one of its kind may have been settled while the page was open.
  const show = asked !== "all" && kinds.includes(asked) ? asked : "all";
  if (!late.length) {
    return <EmptyState title="كله في وقته">أول ما حاجة تعدّي الوقت المسموح هتظهر هنا، وهيوصلك تنبيه بيها.</EmptyState>;
  }
  return (
    <>
      {kinds.length > 1 && (
        <Tabs
          label="النوع"
          value={show}
          onChange={setShow}
          options={[
            ["all", "الكل", late.length],
            ...kinds.map((k): [Deadline, string, number] => [
              k,
              DEADLINES[k].label,
              late.filter((l) => l.kind === k).length,
            ]),
          ]}
        />
      )}
      <table className={`table ${styles.late}`}>
        <thead>
          <tr>
            <th>العميل</th>
            <th className="md">مع مين</th>
            <th>بقاله</th>
            <ActionsHead />
          </tr>
        </thead>
        <tbody>
          {late
            .filter((l) => show === "all" || l.kind === show)
            .map((l) => (
              <tr key={l.key}>
                <td>
                  <Link className="duo" href={l.href}>
                    <strong>{l.customer.name}</strong>
                    <small>
                      {l.what}
                      {l.owner && <span className={styles.small}> · {l.owner.name}</span>}
                    </small>
                  </Link>
                </td>
                <td className="md">{l.owner?.name ?? "محدش"}</td>
                <td>
                  <span className="duo">
                    <span>
                      <Chip tone={l.level === 2 ? "bad" : "warn"}>{formatWorkTime(l.waited)}</Chip>
                    </span>
                    <small>
                      الحد {workDays(l.limit)}
                      {l.level === 2 && "، وعدّى ضعفه"}
                    </small>
                  </span>
                </td>
                <td>
                  {l.owner && can(user, "user.view_board", l.owner) && (
                    <Button icon={BellRing} onClick={() => setPoke(l.owner)} aria-label={`نكزة لـ ${l.owner.name}`}>
                      <span className={styles.wide}>نكزة</span>
                    </Button>
                  )}
                  {!l.owner && user.level !== "dept_viewer" && (
                    <Link className="btn" href="/board/team" aria-label={`وزّع ${l.customer.name}`}>
                      <Share2 size={15} />
                      <span className={styles.wide}>وزّع</span>
                    </Link>
                  )}
                </td>
              </tr>
            ))}
        </tbody>
      </table>
      <NudgeDialog person={poke} close={() => setPoke(null)} />
    </>
  );
}
