"use client";
import {
  Boxes,
  CalendarSync,
  CircleCheckBig,
  FileText,
  Hand,
  type LucideIcon,
  Phone,
  Sparkles,
  TriangleAlert,
  UserPlus,
  UsersRound,
  Wallet,
  Wrench,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";
import { Later } from "@/features/needs/later";
import { TimeButton } from "@/features/time/clock";
import { things } from "@/lib/plural";
import { type DigestLine, timedBy, type Work, type WorkKind } from "@/lib/work";
import type { Clock } from "@/server/domain/time";
import { ease, spring } from "@/ui/motion";
import { Button, Chip, IconButton, Pit } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { hideMorning, skip } from "./actions";
import styles from "./board.module.css";
import { WorkAct } from "./work-act";

const ICON: Record<WorkKind, LucideIcon> = {
  unowned: UsersRound,
  waiting: Hand,
  applicants: UserPlus,
  issue: TriangleAlert,
  task: Wrench,
  deal: Phone,
  renewal: CalendarSync,
  payment: Wallet,
  onboarding: Boxes,
  report: FileText,
};

/** "ملخص الصباح". Hidden, it is back tomorrow; the switch in the account menu turns it off for good. */
export function Morning({ lines, name }: { lines: DigestLine[]; name: string }) {
  const { run, busy } = useRun();
  return (
    <div className={styles.morning}>
      <div className="between">
        <h2>ملخص يومك يا {name}</h2>
        <IconButton icon={X} label="اخفيه لبكرة" disabled={busy} onClick={() => run(() => hideMorning(null))} />
      </div>
      {lines.length ? (
        <ul>
          {lines.map((l) => (
            <li key={l.key}>{l.href ? <Link href={l.href}>{l.text}</Link> : l.text}</li>
          ))}
        </ul>
      ) : (
        <p>مفيش حاجة مستنياك النهارده. بداية هادية.</p>
      )}
    </div>
  );
}

/** "الآن": one thing, why it is the one, and the step that settles it. */
export function Now({ work, at, total, timer }: { work: Work; at: number; total: number; timer: Clock["timer"] }) {
  const timed = timedBy(work);
  const { run, busy } = useRun();
  const Icon = ICON[work.kind];
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.section
        key={work.key}
        className={`card ${styles.now}`}
        aria-label="الآن"
        initial={{ opacity: 0, y: 22, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, x: -60, transition: { duration: 0.18 } }}
        transition={spring}
      >
        <div className="between">
          <Chip tone="info">الآن</Chip>
          <small>
            <span className="num">{at}</span> من <span className="num">{total}</span>
          </small>
        </div>
        <div className={styles.what}>
          <Pit icon={Icon} />
          <div>
            <h2>{work.title}</h2>
            {work.customer && (
              <Link className="link" href={work.href}>
                {work.customer.name}
              </Link>
            )}
            <p className="muted">{work.why}</p>
          </div>
        </div>
        <p className={styles.tip}>
          <Sparkles size={15} />
          {work.tip}
        </p>
        <div className={styles.acts}>
          <WorkAct work={work} primary />
          <Later itemKey={work.key} title={work.title} text="لاحقًا" />
          {timed && (
            <TimeButton
              {...timed}
              running={
                timer && timer.customer.id === timed.customerId && timer.taskId === timed.taskId
                  ? timer.startedAt
                  : null
              }
            />
          )}
          <Button
            disabled={busy}
            onClick={() => run(() => skip(work.key))}
            title="هنقترح غيرها النهارده، وهتفضل في القايمة"
          >
            غير مفيدة
          </Button>
        </div>
      </motion.section>
    </AnimatePresence>
  );
}

const AT_ONCE = 8;
/** "مهامي": the whole day in order. What is done closes its gap softly. */
export function WorkList({ work, later, all }: { work: Work[]; later: number; all?: boolean }) {
  const [most, setMost] = useState(all ? Number.POSITIVE_INFINITY : AT_ONCE);
  return (
    <>
      <ul className={styles.works}>
        <AnimatePresence initial={false} mode="popLayout">
          {work.slice(0, most).map((w) => {
            const Icon = ICON[w.kind];
            return (
              <motion.li
                key={w.key}
                layout="position"
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.12 } }}
                transition={{ duration: 0.25, ease }}
              >
                <Pit icon={Icon} />
                <Link href={w.href}>
                  <strong>{w.title}</strong>
                  <small>{[w.customer?.name, w.why].filter(Boolean).join(" · ")}</small>
                  {w.instead && <Chip>بدل {w.instead}</Chip>}
                </Link>
                <span className={styles.end}>
                  <WorkAct work={w} />
                  <Later itemKey={w.key} title={w.title} timed={timedBy(w)} />
                </span>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
      {!work.length && (
        <p className={styles.free}>
          <CircleCheckBig size={18} />
          {later ? "خلّصت اللي قدامك النهارده." : "مفيش حاجة مستنياك. يومك فاضي."}
        </p>
      )}
      {work.length > most && <Button onClick={() => setMost((m) => m + AT_ONCE)}>اعرض كمان</Button>}
      {later > 0 && <small>أجّلت {things(later)}، وهترجعلك في وقتها.</small>}
    </>
  );
}
