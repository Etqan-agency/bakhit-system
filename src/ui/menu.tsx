"use client";
import { EllipsisVertical, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";
import { IconButton } from "./primitives";

export type MenuItem = { label: string; icon: LucideIcon; onSelect: () => void };

/** The rest of what can be done with one thing. Moves like the account menu. */
export function Menu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  if (!items.length) return null;
  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen} dir="rtl" modal={false}>
      <DropdownMenu.Trigger asChild>
        <IconButton icon={EllipsisVertical} label={label} />
      </DropdownMenu.Trigger>
      <AnimatePresence>
        {open && (
          <DropdownMenu.Portal forceMount>
            <DropdownMenu.Content asChild forceMount align="end" sideOffset={6} collisionPadding={8}>
              <motion.div
                className="menu"
                style={{ position: "static" }}
                initial={{ opacity: 0, y: -8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16 }}
              >
                {items.map(({ label: text, icon: Icon, onSelect }) => (
                  <DropdownMenu.Item key={text} asChild onSelect={onSelect}>
                    <button type="button">
                      <Icon size={17} />
                      {text}
                    </button>
                  </DropdownMenu.Item>
                ))}
              </motion.div>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        )}
      </AnimatePresence>
    </DropdownMenu.Root>
  );
}
