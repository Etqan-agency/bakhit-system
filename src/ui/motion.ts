import type { Transition, Variants } from "motion/react";

/** The one spring used for everything that travels: rail spot, sliding pill, switch, toast. */
export const spring = { type: "spring", stiffness: 210, damping: 30, mass: 1 } satisfies Transition;
export const still = { duration: 0 } satisfies Transition;
export const ease = [0.2, 0.7, 0.2, 1] as const;

export const stagger: Variants = { show: { transition: { staggerChildren: 0.06 } } };
export const rise: Variants = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { duration: 0.42, ease } },
};

export const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
export const prefersStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
