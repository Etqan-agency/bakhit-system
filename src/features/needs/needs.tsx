"use client";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import type { Need } from "@/lib/needs";
import { ease } from "@/ui/motion";
import { Button } from "@/ui/primitives";
import { NeedRow } from "./need-row";

const AT_ONCE = 8;

/** The list itself, in the bell and on the board. What was settled closes its gap softly. */
export function NeedList({ needs, onLeave, all }: { needs: Need[]; onLeave?: () => void; all?: boolean }) {
  const [most, setMost] = useState(all ? Number.POSITIVE_INFINITY : AT_ONCE);
  return (
    <>
      <AnimatePresence initial={false} mode="popLayout">
        {needs.slice(0, most).map((n) => (
          <motion.div
            key={n.key}
            layout="position"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={{ duration: 0.25, ease }}
          >
            <NeedRow need={n} onLeave={onLeave} />
          </motion.div>
        ))}
      </AnimatePresence>
      {needs.length > most && <Button onClick={() => setMost((m) => m + AT_ONCE)}>اعرض كمان</Button>}
    </>
  );
}
