"use client";
import { Check, CircleAlert, type LucideIcon, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Dialog as Radix } from "radix-ui";
import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from "react";
import { spring } from "./motion";
import { IconButton, Pit } from "./primitives";

type Common = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  note?: string;
  children: ReactNode;
  footer?: ReactNode;
};

const Veil = () => (
  <Radix.Overlay asChild forceMount>
    <motion.div
      className="veil"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
    />
  </Radix.Overlay>
);

const Header = ({ icon, title, note }: { icon?: LucideIcon; title: string; note?: string }) => (
  <header>
    {icon && <Pit icon={icon} />}
    <div className="duo">
      <Radix.Title>{title}</Radix.Title>
      {note && <small>{note}</small>}
    </div>
    <Radix.Close asChild>
      <IconButton icon={X} label="إغلاق" />
    </Radix.Close>
  </header>
);

export function Dialog({
  open,
  onOpenChange,
  title,
  note,
  icon,
  width = 600,
  bare,
  className = "",
  children,
  footer,
}: Common & { icon?: LucideIcon; width?: number; bare?: boolean; className?: string }) {
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Radix.Portal forceMount>
            <Veil />
            <div className="stage">
              <Radix.Content asChild forceMount aria-describedby={undefined}>
                <motion.div
                  className={`dialog ${className}`}
                  style={{ "--w": `${width}px` }}
                  initial={{ opacity: 0, scale: 0.93, y: 18 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.13 } }}
                  transition={{ type: "spring", stiffness: 340, damping: 28 }}
                >
                  {bare ? (
                    <Radix.Title className="sr-only">{title}</Radix.Title>
                  ) : (
                    <Header icon={icon} title={title} note={note} />
                  )}
                  {children}
                  {footer && <footer>{footer}</footer>}
                </motion.div>
              </Radix.Content>
            </div>
          </Radix.Portal>
        )}
      </AnimatePresence>
    </Radix.Root>
  );
}

/** Slides in from the left edge, opposite the rail */
export function Drawer({ open, onOpenChange, title, note, children, footer }: Common) {
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Radix.Portal forceMount>
            <Veil />
            <Radix.Content asChild forceMount aria-describedby={undefined}>
              <motion.div
                className="dialog drawer"
                initial={{ x: "-105%" }}
                animate={{ x: 0 }}
                exit={{ x: "-105%", transition: { duration: 0.2, ease: [0.5, 0, 1, 0.6] } }}
                transition={spring}
              >
                <Header title={title} note={note} />
                <div className="body">{children}</div>
                {footer && <footer>{footer}</footer>}
              </motion.div>
            </Radix.Content>
          </Radix.Portal>
        )}
      </AnimatePresence>
    </Radix.Root>
  );
}

type Notice = { id: number; text: string; bad?: boolean };
const ToastContext = createContext<(text: string, options?: { bad?: boolean }) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const notify = useCallback((text: string, options?: { bad?: boolean }) => {
    clearTimeout(timer.current);
    setNotice({ id: Date.now(), text, ...options });
    timer.current = setTimeout(() => setNotice(null), options?.bad ? 6000 : 3000);
  }, []);
  const Icon = notice?.bad ? CircleAlert : Check;
  return (
    <ToastContext value={notify}>
      {children}
      <div role="status" aria-live="polite">
        <AnimatePresence>
          {notice && (
            <motion.div
              key={notice.id}
              className="toast"
              data-bad={notice.bad}
              initial={{ opacity: 0, y: 30, x: "-50%" }}
              animate={{ opacity: 1, y: 0, x: "-50%" }}
              exit={{ opacity: 0, y: 12, x: "-50%" }}
              transition={spring}
            >
              <Icon size={18} />
              {notice.text}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </ToastContext>
  );
}
