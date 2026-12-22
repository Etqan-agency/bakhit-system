"use client";
import { Moon, Sun } from "lucide-react";
import { AnimatePresence, motion, useAnimate } from "motion/react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { Logo } from "@/ui/brand";
import { useSize, useViewport } from "@/ui/hooks";
import { prefersStill } from "@/ui/motion";
import { usePreferences } from "@/ui/preferences";
import { IconButton } from "@/ui/primitives";
import { morphFrames } from "@/ui/shell/geometry";

const DEFAULT_SECTIONS = 6;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

type Props = {
  /** Coming back from inside the app: the rail folds back into this card */
  returning?: boolean;
  children: (leave: (sections: number) => Promise<void>) => ReactNode;
};

export function AuthCard({ returning = false, children }: Props) {
  const view = useViewport();
  const { theme, toggleTheme } = usePreferences();
  const [scope, morph] = useAnimate<HTMLDivElement>();
  const [shown, setShown] = useState(!returning);
  const [placed, setPlaced] = useState(false);
  const form = useRef<HTMLDivElement>(null);
  const { h: height } = useSize(form);
  const busy = useRef(false);
  const settled = useRef(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-place only when the window or the form changes size
  useLayoutEffect(() => {
    const el = scope.current;
    if (!el || !view || !height || busy.current) return;
    const frames = morphFrames(view, DEFAULT_SECTIONS, height);
    const snap = { duration: 0 };
    if (settled.current || !returning || prefersStill()) {
      morph(
        el,
        frames.card,
        settled.current && !prefersStill() ? { type: "spring", stiffness: 230, damping: 32 } : snap,
      );
      settled.current = true;
      setShown(true);
      setPlaced(true);
      return;
    }
    busy.current = true;
    settled.current = true;
    (async () => {
      await morph(el, frames.rail, snap);
      setPlaced(true);
      await morph(el, frames.dot, { duration: 0.34, ease: [0.5, 0, 0.2, 1] });
      await morph(el, frames.circle, { duration: 0.45, ease: [0.5, 0, 0.1, 1] });
      setShown(true);
      await morph(el, frames.card, { type: "spring", stiffness: 230, damping: 32 });
      busy.current = false;
    })();
  }, [view?.w, view?.h, height]);

  const leave = async (sections: number) => {
    const el = scope.current;
    if (!el || !view || prefersStill()) return;
    busy.current = true;
    const frames = morphFrames(view, sections || DEFAULT_SECTIONS, height);
    setShown(false);
    await pause(170);
    await morph(el, frames.circle, { duration: 0.5, ease: [0.6, 0, 0.15, 1] });
    await morph(el, frames.dot, { duration: 0.5, ease: [0.55, 0, 0.1, 1] });
    await morph(el, frames.rail, { type: "spring", duration: 0.55, bounce: 0 });
  };

  const width = view ? Math.min(348, view.w - 32) : 348;
  return (
    <main>
      <div ref={scope} className="blob" style={{ visibility: placed ? "visible" : "hidden" }}>
        <AnimatePresence initial={false}>
          <motion.div
            key="card"
            ref={form}
            className="signin"
            style={{ width, pointerEvents: shown ? "auto" : "none" }}
            inert={!shown}
            animate={{ opacity: shown ? 1 : 0, scale: shown ? 1 : 0.94 }}
            transition={{ duration: 0.17 }}
          >
            <header>
              <Logo />
              <IconButton
                icon={theme === "dark" ? Moon : Sun}
                label="تغيير المظهر"
                onClick={(e) => toggleTheme(e.currentTarget)}
              />
            </header>
            {children(leave)}
          </motion.div>
        </AnimatePresence>
      </div>
    </main>
  );
}
