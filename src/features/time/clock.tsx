"use client";
import { CirclePlay, CircleStop, LogOut, Timer } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { Popover } from "radix-ui";
import { useState } from "react";
import { formatTime } from "@/lib/dates";
import type { Clock as ClockState } from "@/server/domain/time";
import { Button } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { end, start, stopTiming, time } from "./actions";
import { Adding, Ticking } from "./ticking";
import styles from "./time.module.css";

/** "وقتي", from every page: coming, leaving, and what is being timed. Only what the person starts is recorded. */
export function Clock({ since, before, timer }: ClockState) {
  const { run, busy, toast } = useRun();
  const [open, setOpen] = useState(false);
  const state = timer ? "timing" : since ? "working" : "off";
  const says = { timing: `العدّاد شغال على ${timer?.customer.name}`, working: "إنت في الشغل", off: "لسه ما بدأتش" };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        className={`btn icon ${styles.trigger}`}
        data-state-of={state}
        aria-label={`وقتي: ${says[state]}`}
        title="وقتي"
      >
        <Timer size={17} />
        {since && <i className={styles.dot} />}
      </Popover.Trigger>
      <AnimatePresence>
        {open && (
          <Popover.Portal forceMount>
            <Popover.Content asChild forceMount align="end" sideOffset={8} collisionPadding={12} aria-label="وقتي">
              <motion.div
                className={styles.panel}
                style={{ zIndex: 30 }}
                initial={{ opacity: 0, y: -8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16 }}
              >
                <div className="between">
                  <span className="duo">
                    <small>النهارده</small>
                    <strong className={styles.today}>
                      <Adding since={since} before={before} />
                    </strong>
                  </span>
                  {since ? (
                    <Button
                      icon={LogOut}
                      disabled={busy}
                      onClick={() =>
                        run(
                          () => end(null),
                          () => toast("اتسجّل انصرافك. لو راجع تاني، ابدأ من جديد والوقت بيتجمع"),
                        )
                      }
                    >
                      انصراف
                    </Button>
                  ) : (
                    <Button
                      primary
                      icon={CirclePlay}
                      disabled={busy}
                      onClick={() =>
                        run(
                          () => start(null),
                          () => toast("بداية موفقة"),
                        )
                      }
                    >
                      {before ? "رجعت للشغل" : "ابدأ الشغل"}
                    </Button>
                  )}
                </div>
                {since && <small>بدأت الساعة {formatTime(new Date(since))}</small>}
                {timer ? (
                  <div className="stat-row">
                    <span className="duo">
                      <Link href={`/customers/${timer.customer.id}`} onClick={() => setOpen(false)}>
                        <strong>{timer.customer.name}</strong>
                      </Link>
                      <small>
                        {timer.task && `${timer.task} · `}
                        <Ticking since={timer.startedAt} />
                      </small>
                    </span>
                    <Button icon={CircleStop} disabled={busy} onClick={() => run(() => stopTiming(null))}>
                      وقّف
                    </Button>
                  </div>
                ) : (
                  <small>عشان تحسب وقت عميل أو مهمة، دوس «ابدأ العدّاد» من ملف العميل.</small>
                )}
                <Link className="link" href="/board/time" onClick={() => setOpen(false)}>
                  وقتي الأسبوع ده
                </Link>
              </motion.div>
            </Popover.Content>
          </Popover.Portal>
        )}
      </AnimatePresence>
    </Popover.Root>
  );
}

/** On a customer's file and on the board's card. Starting stops whatever else was running. */
type TimeButtonProps = { customerId: string; taskId?: string | null; running: Date | null };
export function TimeButton({ customerId, taskId = null, running }: TimeButtonProps) {
  const { run, busy, toast } = useRun();
  return running ? (
    <Button icon={CircleStop} disabled={busy} onClick={() => run(() => stopTiming(null))}>
      <span className="sr-only">وقّف العدّاد</span>
      <Ticking since={running} />
    </Button>
  ) : (
    <Button
      icon={Timer}
      disabled={busy}
      onClick={() =>
        run(
          () => time({ customerId, taskId }),
          () => toast("العدّاد شغال"),
        )
      }
    >
      ابدأ العدّاد
    </Button>
  );
}
