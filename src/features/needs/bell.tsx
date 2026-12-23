"use client";
import { Bell as BellIcon, BellOff, BellRing, MessagesSquare } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { Popover } from "radix-ui";
import { useEffect, useState } from "react";
import { type Need, type Presence, ringing } from "@/lib/needs";
import { rooms } from "@/lib/plural";
import { spring } from "@/ui/motion";
import { useRun } from "@/ui/use-run";
import { seenAll } from "./actions";
import { deviceState } from "./device";
import { NeedList } from "./needs";
import styles from "./needs.module.css";

type Props = { needs: Need[]; unread: number; presence: Presence; userId: string; onDevice: () => void };

/** "يحتاجك": everything that waits, from every page. "Do not disturb" quiets the number, it hides nothing. */
export function Bell({ needs, unread, presence, userId, onDevice }: Props) {
  const { run, busy } = useRun();
  const [open, setOpen] = useState(false);
  const [offer, setOffer] = useState(false);
  useEffect(() => {
    if (open) deviceState(userId).then((state) => setOffer(state === "off" || state === "install"));
  }, [open, userId]);
  const close = () => setOpen(false);
  const quiet = presence === "dnd";
  const count = ringing(needs, presence).length + (unread && !quiet ? 1 : 0);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        className={`btn icon ${styles.bell}`}
        aria-label={count ? `يحتاجك: ${count}` : "يحتاجك"}
        title="يحتاجك"
      >
        {quiet ? <BellOff size={17} /> : <BellIcon size={17} />}
        <AnimatePresence>
          {count > 0 && (
            <motion.span
              key={count}
              className={`num ${styles.count}`}
              initial={{ scale: 0.4 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0 }}
              transition={spring}
            >
              {count > 99 ? "99+" : count}
            </motion.span>
          )}
        </AnimatePresence>
      </Popover.Trigger>
      <AnimatePresence>
        {open && (
          <Popover.Portal forceMount>
            <Popover.Content asChild forceMount align="end" sideOffset={8} collisionPadding={12} aria-label="يحتاجك">
              <motion.div
                className={styles.panel}
                style={{ zIndex: 30 }}
                initial={{ opacity: 0, y: -8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16 }}
              >
                <div className="between">
                  <h2>يحتاجك</h2>
                  {needs.some((n) => n.kind === "notice") && (
                    <button type="button" className="link" disabled={busy} onClick={() => run(() => seenAll(null))}>
                      علّم الإشعارات كمقروءة
                    </button>
                  )}
                </div>
                {quiet && <small>حالتك «لا تزعج»: الرقم بيعدّ المهم بس.</small>}
                {unread > 0 && (
                  <Link className={styles.line} href="/chat" onClick={close}>
                    <MessagesSquare size={16} />
                    رسايل جديدة في {rooms(unread)}
                  </Link>
                )}
                <NeedList needs={needs} onLeave={close} />
                {!needs.length && !unread && <p className={styles.quiet}>مفيش حاجة مستنياك دلوقتي.</p>}
                {offer && (
                  <button
                    type="button"
                    className={styles.line}
                    onClick={() => {
                      close();
                      onDevice();
                    }}
                  >
                    <BellRing size={16} />
                    وصّلها على الجهاز ده والسيستم مقفول
                  </button>
                )}
              </motion.div>
            </Popover.Content>
          </Popover.Portal>
        )}
      </AnimatePresence>
    </Popover.Root>
  );
}
