"use client";
import { Moon, Sun } from "lucide-react";
import { type MotionValue, motion, useTransform } from "motion/react";
import type { NavSection } from "@/lib/nav";
import Link from "@/ui/link";
import { usePreferences } from "../preferences";
import { type Rail as Geometry, railPath } from "./geometry";
import { Going } from "./going";

const MotionLink = motion.create(Link);

type Props = {
  geometry: Geometry;
  at: MotionValue<number>;
  swell: MotionValue<number>;
  sections: NavSection[];
  active: string | undefined;
  /** signing out: the buttons go, last one first, and the bare rail stays for the sign-in page */
  leaving: boolean;
};

export function Rail({ geometry: g, at, swell, sections, active, leaving }: Props) {
  const { theme, toggleTheme } = usePreferences();
  const lift = g.amp * 0.72;
  const middle = g.width / 2;
  const path = useTransform<number, string>([at, swell], ([center = 0, s = 0]) => railPath(g, center, s));
  const lifted = useTransform(swell, (s) => middle - lift * s);

  const place = (i: number, on: boolean) => {
    const along = g.centers[i] ?? 0;
    const across = middle - (on ? lift : 0);
    return g.flat ? { x: along, y: across } : { x: across, y: along };
  };
  const enter = (i: number) => ({
    initial: { opacity: 0, scale: 0.2, ...place(i, false) },
    transition: {
      type: "spring" as const,
      stiffness: 210,
      damping: 30,
      mass: 1,
      opacity: { delay: 0.04 * i, duration: 0.2 },
      scale: { delay: 0.04 * i, type: "spring" as const, stiffness: 420, damping: 42 },
    },
  });
  const last = sections.length;
  const pose = (i: number, on: boolean) =>
    leaving
      ? {
          opacity: 0,
          scale: 0.2,
          ...place(i, false),
          transition: { duration: 0.22, ease: "easeIn" as const, delay: (0.16 * (last - i)) / last },
        }
      : { opacity: 1, scale: 1, ...place(i, on) };
  const ThemeIcon = theme === "dark" ? Moon : Sun;

  return (
    <nav
      className="rail"
      aria-label="الأقسام"
      inert={leaving}
      style={{ left: g.x, top: g.y, width: g.flat ? g.length : g.width, height: g.flat ? g.width : g.length }}
    >
      <svg className="shape" width="1" height="1" aria-hidden>
        <motion.path d={path} />
      </svg>
      {/* On a page of no section it would stand on the first icon and hide it. */}
      <motion.span
        className="spot"
        hidden={!active}
        style={{ scale: swell, ...(g.flat ? { x: at, y: lifted } : { x: lifted, y: at }) }}
      />
      {sections.map((section, i) => {
        const on = section.id === active;
        const Icon = section.icon;
        return (
          <MotionLink
            key={section.id}
            href={section.pages[0]?.href ?? "/"}
            aria-label={section.label}
            title={section.label}
            aria-current={on ? "page" : undefined}
            {...enter(i)}
            animate={pose(i, on)}
          >
            <Icon size={20} strokeWidth={1.9} />
            <Going />
          </MotionLink>
        );
      })}
      <motion.button
        type="button"
        aria-label="تغيير المظهر"
        title="تغيير المظهر"
        onClick={(e) => toggleTheme(e.currentTarget)}
        {...enter(last)}
        animate={pose(last, false)}
      >
        <ThemeIcon size={19} strokeWidth={1.9} />
      </motion.button>
    </nav>
  );
}
