"use client";
import { ChevronDown, LogOut, Search } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { Popover } from "radix-ui";
import { useState } from "react";
import { authClient } from "@/features/auth/client";
import { LEVEL } from "@/lib/labels";
import type { NavPage } from "@/lib/nav";
import type { Actor } from "@/lib/policy";
import { Keys } from "../interactive";
import { type TextSize, usePreferences } from "../preferences";
import { Avatar } from "../primitives";
import { Palette, usePalette } from "./palette";

const SIZES = [
  ["small", "صغير"],
  ["normal", "عادي"],
  ["large", "كبير"],
] as const satisfies readonly (readonly [TextSize, string])[];

export function Topbar({ user, pages }: { user: Actor; pages: (NavPage & { section: string })[] }) {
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
        <Popover.Root open={menu} onOpenChange={setMenu}>
          <div style={{ position: "relative" }}>
            <Popover.Trigger className="profile" aria-label="قائمة الحساب">
              <Avatar name={user.name} />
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
    </>
  );
}
