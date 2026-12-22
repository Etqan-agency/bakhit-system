"use client";
import { animate, motion, useMotionValue, useTransform } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { visibleNav } from "@/lib/nav";
import type { Actor } from "@/lib/policy";
import type { Desk } from "@/server/desk";
import { Logo } from "../brand";
import { useSize, useViewport } from "../hooks";
import { Live } from "../live";
import { prefersStill, spring, still } from "../motion";
import { panelPath, railGeometry } from "./geometry";
import { Rail } from "./rail";
import { Topbar } from "./topbar";

const TITLE_HEIGHT = 58;
const PANEL_TOP = 14;
// Only used for the first paint, before the real window is measured.
const ASSUMED = { w: 1440, h: 900, phone: false };

export function Shell({ user, desk, children }: { user: Actor; desk: Desk; children: ReactNode }) {
  const pathname = usePathname();
  const measured = useViewport();
  const view = measured ?? ASSUMED;
  const sections = useMemo(() => visibleNav(user), [user]);
  const pages = sections.flatMap((s) => s.pages);
  // Longest match wins, so /team/members is not mistaken for /team.
  const page = pages
    .filter((p) => pathname === p.href || pathname.startsWith(`${p.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
  const section = sections.find((s) => page && s.pages.includes(page));
  const rail = railGeometry(view, sections.length);
  const target = rail.centers[section ? sections.indexOf(section) : 0] ?? 0;

  const at = useMotionValue(target);
  const swell = useMotionValue(0);
  const viewKey = `${view.w}x${view.h}`;
  const lastView = useRef(viewKey);
  useEffect(() => {
    // Travel between sections, but jump when the window itself changed.
    if (lastView.current !== viewKey || prefersStill()) {
      lastView.current = viewKey;
      at.set(target);
      return;
    }
    const run = animate(at, target, spring);
    return () => run.stop();
  }, [target, viewKey, at]);
  useEffect(() => {
    const run = animate(
      swell,
      1,
      prefersStill() ? still : { type: "spring", stiffness: 200, damping: 30, delay: 0.28 },
    );
    return () => run.stop();
  }, [swell]);

  const panel = useRef<HTMLElement>(null);
  const title = useRef<HTMLDivElement>(null);
  const size = useSize(panel);
  const tab = useMotionValue(190);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the title's width follows its text
  useLayoutEffect(() => {
    const width = (title.current?.offsetWidth ?? 120) + (view.phone ? 48 : 70);
    const run = animate(tab, width, prefersStill() ? still : spring);
    return () => run.stop();
  }, [page?.label, view.phone, tab]);
  const shape = useTransform<number, string>([at, swell, tab], ([center = 0, s = 0, t = 0]) =>
    panelPath({
      w: size.w,
      h: size.h,
      tab: t,
      drop: TITLE_HEIGHT,
      center: rail.y + center - PANEL_TOP,
      dent: view.phone ? 0 : 15 * s,
    }),
  );

  const content = useRef<HTMLDivElement>(null);
  const subnav = useRef<HTMLElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per page
  useEffect(() => {
    if (content.current) content.current.scrollTop = 0;
    subnav.current
      ?.querySelector("[aria-current]")
      ?.scrollIntoView({ block: "nearest", inline: "center", behavior: prefersStill() ? "auto" : "smooth" });
  }, [pathname]);

  const Icon = page?.icon;
  return (
    <>
      <motion.main
        ref={panel}
        className="panel"
        initial={{ opacity: 0, x: 70 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ type: "spring", stiffness: 150, damping: 26, delay: 0.2, opacity: { duration: 0.3, delay: 0.2 } }}
      >
        <svg className="shape" width={size.w} height={size.h} aria-hidden>
          <motion.path d={shape} />
        </svg>
        <div className="title" ref={title}>
          {Icon && <Icon size={19} />}
          {page?.label}
        </div>
        <div className="inner">
          <div className="side">
            <nav className="subnav" ref={subnav} aria-label={section?.label}>
              {section?.pages.map((p) => {
                const on = p === page;
                return (
                  <Link key={p.href} href={p.href} aria-current={on ? "page" : undefined}>
                    {on && <motion.span className="pill" layoutId="pill" transition={spring} />}
                    <p.icon size={18} />
                    <span>{p.label}</span>
                  </Link>
                );
              })}
            </nav>
            <div className="side-foot">
              <Logo />
            </div>
          </div>
          {/* In the tab order, so a page without a single button still scrolls from the keyboard. */}
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls has to be reachable */}
          <div className="content" ref={content} tabIndex={0}>
            {children}
          </div>
        </div>
      </motion.main>
      <Live at={desk.at} />
      <Topbar
        user={user}
        desk={desk}
        pages={sections.flatMap((s) => s.pages.map((p) => ({ ...p, section: s.label })))}
      />
      {measured && <Rail geometry={rail} at={at} swell={swell} sections={sections} active={section?.id} />}
    </>
  );
}
