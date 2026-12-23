"use client";
import { BellRing, Check, ChevronDown, Compass, LogOut, Moon, Plus, Search, ShieldCheck, Sun } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { usePathname } from "next/navigation";
import { Popover } from "radix-ui";
import { useEffect, useState } from "react";
import { SecurityDialog } from "@/features/auth/security";
import { prefs as savePrefs } from "@/features/board/actions";
import { presence as savePresence } from "@/features/needs/actions";
import { Bell } from "@/features/needs/bell";
import { keepRegistered } from "@/features/needs/device";
import { DeviceDialog } from "@/features/needs/device-dialog";
import { Quick, useQuick } from "@/features/needs/quick";
import { Clock } from "@/features/time/clock";
import { LEVEL } from "@/lib/labels";
import type { NavPage } from "@/lib/nav";
import { PRESENCE, type Presence } from "@/lib/needs";
import type { Actor } from "@/lib/policy";
import type { Desk } from "@/server/desk";
import { Keys, Switch } from "../interactive";
import { type TextSize, usePreferences } from "../preferences";
import { Face, PresenceDot } from "../presence";
import { useRun } from "../use-run";
import { Palette, usePalette } from "./palette";
import styles from "./topbar.module.css";
import { Tour } from "./tour";

const SIZES = [
  ["small", "صغير"],
  ["normal", "عادي"],
  ["large", "كبير"],
] as const satisfies readonly (readonly [TextSize, string])[];

type Props = {
  user: Actor;
  desk: Desk;
  pages: (NavPage & { section: string })[];
  /** signing out: it goes back up where it came from */
  leaving: boolean;
  signOut: () => void;
};
export function Topbar({ user, desk, pages, leaving, signOut }: Props) {
  const quick = useQuick();
  const { run } = useRun();
  const palette = usePalette();
  const { size, setSize, theme, toggleTheme } = usePreferences();
  const [menu, setMenu] = useState(false);
  const [tour, setTour] = useState(false);
  const [security, setSecurity] = useState(false);
  const [device, setDevice] = useState(false);
  useEffect(() => {
    keepRegistered(user.id, desk.pushKey);
  }, [user.id, desk.pushKey]);
  // The first day at work opens with it, once the page has settled.
  const fresh = usePathname() === "/board" && desk.prefs.tourDone !== true;
  useEffect(() => {
    if (!fresh) return;
    const wait = setTimeout(() => setTour(true), 1200);
    return () => clearTimeout(wait);
  }, [fresh]);
  const endTour = () => {
    setTour(false);
    if (desk.prefs.tourDone !== true) run(() => savePrefs({ tourDone: true }));
  };

  return (
    <>
      <motion.div
        className="topbar"
        inert={leaving}
        initial={{ opacity: 0, y: -16 }}
        animate={
          leaving ? { opacity: 0, y: -16, transition: { duration: 0.22, ease: "easeIn" } } : { opacity: 1, y: 0 }
        }
        transition={{ delay: 0.42, duration: 0.35 }}
      >
        <button type="button" className="search" onClick={() => palette.setOpen(true)}>
          <Search size={17} />
          {/* The name of the button. Not a span: phones hide those and leave the icon. */}
          <i className="sr-only">بحث</i>
          <span aria-hidden>بحث</span>
          <kbd dir="ltr" aria-hidden>
            Ctrl K
          </kbd>
        </button>
        <button
          type="button"
          className={`btn icon ${styles.tool}`}
          onClick={() => quick.setOpen(true)}
          aria-label="تسجيل سريع"
          title="تسجيل سريع (N)"
        >
          <Plus size={17} />
        </button>
        <Clock {...desk.clock} />
        <Bell {...desk} userId={user.id} onDevice={() => setDevice(true)} />
        <Popover.Root open={menu} onOpenChange={setMenu}>
          <div style={{ position: "relative" }}>
            <Popover.Trigger className="profile">
              <i className="sr-only">قائمة الحساب: {user.name}</i>
              <Face name={user.name} presence={desk.presence} />
              <span aria-hidden>{user.name}</span>
              <ChevronDown size={16} />
            </Popover.Trigger>
            <AnimatePresence>
              {menu && (
                <Popover.Content asChild forceMount align="end" sideOffset={8} aria-label="قائمة الحساب">
                  <motion.div
                    className="menu wide"
                    style={{ position: "static" }}
                    initial={{ opacity: 0, y: -8, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16 }}
                  >
                    <div className="setting">
                      <span>
                        <strong>{user.name}</strong>
                        <small>{LEVEL[user.level]}</small>
                      </span>
                    </div>
                    <hr />
                    <div role="radiogroup" aria-label="حالتي">
                      {(Object.entries(PRESENCE) as [Presence, string][]).map(([key, label]) => (
                        // biome-ignore lint/a11y/useSemanticElements: a menu line, styled like the others
                        <button
                          key={key}
                          type="button"
                          role="radio"
                          aria-checked={desk.presence === key}
                          onClick={() => run(() => savePresence(key))}
                        >
                          <PresenceDot presence={key} />
                          {label}
                          {desk.presence === key && <Check size={15} style={{ marginInlineStart: "auto" }} />}
                        </button>
                      ))}
                    </div>
                    <hr />
                    <div className="setting">
                      <span>حجم الخط</span>
                      <Keys label="حجم الخط" value={size} onChange={setSize} options={SIZES} />
                    </div>
                    <div className={`setting ${styles.setting}`}>
                      <span>ملخص الصباح</span>
                      <Switch
                        label="ملخص الصباح"
                        checked={desk.prefs.morningSummary !== false}
                        onChange={(on) => run(() => savePrefs({ morningSummary: on }))}
                      />
                    </div>
                    <hr />
                    <button type="button" onClick={(e) => toggleTheme(e.currentTarget)}>
                      {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
                      {theme === "dark" ? "المظهر الفاتح" : "المظهر الغامق"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(false);
                        setDevice(true);
                      }}
                    >
                      <BellRing size={17} />
                      الإشعارات
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(false);
                        setSecurity(true);
                      }}
                    >
                      <ShieldCheck size={17} />
                      الأمان
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(false);
                        setTour(true);
                      }}
                    >
                      <Compass size={17} />
                      جولة تعريفية
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(false);
                        signOut();
                      }}
                    >
                      <LogOut size={17} />
                      تسجيل الخروج
                    </button>
                  </motion.div>
                </Popover.Content>
              )}
            </AnimatePresence>
          </div>
        </Popover.Root>
      </motion.div>
      <Palette {...palette} pages={pages} />
      <Quick {...quick} />
      <SecurityDialog
        open={security}
        // Turning the second step on starts a new session, and a device belongs to its session.
        close={() => {
          setSecurity(false);
          keepRegistered(user.id, desk.pushKey);
        }}
      />
      <DeviceDialog
        open={device}
        close={() => setDevice(false)}
        userId={user.id}
        pushKey={desk.pushKey}
        anytime={desk.prefs.pushAnytime === true}
      />
      <Tour open={tour} close={endTour} />
    </>
  );
}
