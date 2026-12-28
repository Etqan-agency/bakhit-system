"use client";
import { EllipsisVertical, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";
import { Button, IconButton } from "./primitives";

export type MenuItem = { label: string; icon: LucideIcon; onSelect: () => void };

/** The rest of what can be done with one thing. Moves like the account menu. */
type Props = {
  label: string;
  items: MenuItem[] /** a button with words instead of the three dots */;
  text?: string;
  icon?: LucideIcon;
};
export function Menu({ label, items, text, icon }: Props) {
  const [open, setOpen] = useState(false);
  if (!items.length) return null;
  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen} dir="rtl" modal={false}>
      <DropdownMenu.Trigger
        asChild
        // Inside a disabled fieldset the mouse still reaches the button, and Radix opens on the press.
        onPointerDown={(e) => e.currentTarget.matches(":disabled") && e.preventDefault()}
      >
        {text ? (
          <Button icon={icon} aria-label={label}>
            {text}
          </Button>
        ) : (
          <IconButton icon={EllipsisVertical} label={label} />
        )}
      </DropdownMenu.Trigger>
      <AnimatePresence>
        {open && (
          <DropdownMenu.Portal forceMount>
            {/* It lands at the end of the page, outside everything a screen reader jumps between: so it is a place itself. */}
            <section aria-label={label}>
              <DropdownMenu.Content asChild forceMount align="end" sideOffset={6} collisionPadding={8}>
                <motion.div
                  className="menu"
                  // Radix gives its wrapper the same layer: above windows and drawers (41), below toasts (60).
                  style={{ position: "static", zIndex: 50 }}
                  initial={{ opacity: 0, y: -8, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16 }}
                >
                  {items.map(({ label: line, icon: Icon, onSelect }) => (
                    <DropdownMenu.Item key={line} asChild onSelect={onSelect}>
                      <button type="button">
                        <Icon size={17} />
                        {line}
                      </button>
                    </DropdownMenu.Item>
                  ))}
                </motion.div>
              </DropdownMenu.Content>
            </section>
          </DropdownMenu.Portal>
        )}
      </AnimatePresence>
    </DropdownMenu.Root>
  );
}
