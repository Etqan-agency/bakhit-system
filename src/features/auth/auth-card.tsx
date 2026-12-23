"use client";
import { Moon, Sun } from "lucide-react";
import { AnimatePresence, motion, useAnimate } from "motion/react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { Logo } from "@/ui/brand";
import { useSize, useViewport } from "@/ui/hooks";
import { pause, prefersStill } from "@/ui/motion";
import { usePreferences } from "@/ui/preferences";
import { IconButton } from "@/ui/primitives";
import { morphFrames } from "@/ui/shell/geometry";

const DEFAULT_SECTIONS = 6;
/** Starts from rest: a spring otherwise takes over the speed of the circle and throws the card across the screen. */
const unfold = { type: "spring", stiffness: 230, damping: 32, velocity: 0 } as const;

type Frame = ReturnType<typeof morphFrames>["card"];
/** Before the browser paints. An animation, even one without a length, only shows from the next frame on. */
const put = (el: HTMLElement, { x, y, width, height, borderRadius }: Frame) =>
  Object.assign(el.style, {
    transform: `translateX(${x}px) translateY(${y}px)`,
    width: `${width}px`,
    height: `${height}px`,
    borderRadius,
  });

type Props = {
  /** Coming back from inside the app: the rail, with this many sections, folds back into this card */
  returning?: number;
  children: (leave: (sections: number) => Promise<void>) => ReactNode;
};

export function AuthCard({ returning, children }: Props) {
  const view = useViewport();
  const { theme, toggleTheme } = usePreferences();
  const [scope, morph] = useAnimate<HTMLDivElement>();
  const [shown, setShown] = useState(returning === undefined);
  const [placed, setPlaced] = useState(false);
  const form = useRef<HTMLDivElement>(null);
  const { h: height } = useSize(form);
  const busy = useRef(false);
  const settled = useRef(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-place only when the window or the form changes size
  useLayoutEffect(() => {
    const el = scope.current;
    if (!el || !view || !height || busy.current) return;
    const frames = morphFrames(view, returning || DEFAULT_SECTIONS, height);
    const first = !settled.current;
    settled.current = true;
    setPlaced(true);
    if (first && returning !== undefined && !prefersStill()) {
      put(el, frames.rail);
      busy.current = true;
      // `leave` backwards. Each step starts while the one before is coming to rest, so it is one movement.
      (async () => {
        morph(el, frames.dot, { duration: 0.4, ease: [0.5, 0, 0.2, 1] });
        await pause(350);
        morph(el, frames.circle, { duration: 0.5, ease: [0.6, 0, 0.15, 1] });
        await pause(390);
        const open = morph(el, frames.card, unfold);
        await pause(140);
        setShown(true);
        await open;
        busy.current = false;
        // Loading the page again should not play it again.
        window.history.replaceState(null, "", window.location.pathname);
      })();
      return;
    }
    setShown(true);
    if (first) put(el, frames.card);
    else morph(el, frames.card, prefersStill() ? { duration: 0 } : unfold);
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
      {/* The form stays in the middle while the shape around it changes. */}
      <div
        ref={scope}
        className="blob"
        style={{ visibility: placed ? "visible" : "hidden", display: "grid", placeContent: "center" }}
      >
        <AnimatePresence initial={false}>
          <motion.div
            key="card"
            ref={form}
            className="signin"
            style={{ width, pointerEvents: shown ? "auto" : "none" }}
            inert={!shown}
            animate={{ opacity: shown ? 1 : 0, scale: shown ? 1 : 0.94 }}
            transition={{ duration: shown ? 0.26 : 0.17 }}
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
