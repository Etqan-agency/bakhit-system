"use client";
import { Check, ChevronDown, LogOut, Plus, Search } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { Popover } from "radix-ui";
import { useState } from "react";
import { authClient } from "@/features/auth/client";
import { presence as savePresence } from "@/features/needs/actions";
import { Bell } from "@/features/needs/bell";
import { Quick, useQuick } from "@/features/needs/quick";
import { LEVEL } from "@/lib/labels";
import type { NavPage } from "@/lib/nav";
import { PRESENCE, type Presence } from "@/lib/needs";
import type { Actor } from "@/lib/policy";
import type { Desk } from "@/server/desk";
import { Keys } from "../interactive";
import { type TextSize, usePreferences } from "../preferences";
import { Face, PresenceDot } from "../presence";
import { useRun } from "../use-run";
import { Palette, usePalette } from "./palette";
import styles from "./topbar.module.css";

const SIZES = [
  ["small", "صغير"],
  ["normal", "عادي"],
  ["large", "كبير"],
] as const satisfies readonly (readonly [TextSize, string])[];

type Props = { user: Actor; desk: Desk; pages: (NavPage & { section: string })[] };
export function Topbar({ user, desk, pages }: Props) {
  const quick = useQuick();
  const { run } = useRun();
  const palette = usePalette();
  const router = useRouter();
  const { size, setSize } = usePreferences();
  const [menu, setMenu] = useState(false);

  const signOut = async () => {
    await authClient.signOut();
    router.replace("/login?back");
    router.refresh();
  };

  return (
    <>
      <motion.div
        className="topbar"
        initial={{ opacity: 0, y: -16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.42, duration: 0.35 }}
      >
        <button type="button" className="search" onClick={() => palette.setOpen(true)} aria-label="بحث">
          <Search size={17} />
          <span>بحث</span>
          <kbd dir="ltr">Ctrl K</kbd>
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
        <Bell {...desk} />
        <Popover.Root open={menu} onOpenChange={setMenu}>
          <div style={{ position: "relative" }}>
            <Popover.Trigger className="profile" aria-label="قائمة الحساب">
              <Face name={user.name} presence={desk.presence} />
              <span>{user.name}</span>
              <ChevronDown size={16} />
            </Popover.Trigger>
            <AnimatePresence>
              {menu && (
                <Popover.Content asChild forceMount align="end" sideOffset={8}>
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
                    <hr />
                    <button type="button" onClick={signOut}>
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
    </>
  );
}
