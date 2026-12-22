"use client";
import { createContext, type ReactNode, useContext, useState } from "react";
import { flushSync } from "react-dom";
import { prefersStill } from "./motion";

export type Theme = "light" | "dark";
export type TextSize = "small" | "normal" | "large";
type Preferences = {
  theme: Theme;
  size: TextSize;
  /** Reveals the new theme as a circle growing from the element that was pressed */
  toggleTheme: (from: Element) => void;
  setSize: (size: TextSize) => void;
};

const Context = createContext<Preferences | null>(null);

// Cookies, not localStorage: the server renders the right theme, so there is no flash.
const remember = (name: string, value: string) => {
  // biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is not available everywhere yet
  document.cookie = `${name}=${value};path=/;max-age=31536000;samesite=lax`;
};

export function PreferencesProvider({ children, ...initial }: { children: ReactNode; theme: Theme; size: TextSize }) {
  const [theme, setTheme] = useState(initial.theme);
  const [size, setSizeState] = useState(initial.size);
  const root = () => document.documentElement;

  const toggleTheme = (from: Element) => {
    const next = theme === "dark" ? "light" : "dark";
    const apply = () => {
      root().dataset.theme = next;
      flushSync(() => setTheme(next));
    };
    remember("theme", next);
    if (!document.startViewTransition || prefersStill()) return apply();
    const box = from.getBoundingClientRect();
    root().style.setProperty("--tx", `${box.x + box.width / 2}px`);
    root().style.setProperty("--ty", `${box.y + box.height / 2}px`);
    document.startViewTransition(apply);
  };

  const setSize = (next: TextSize) => {
    root().dataset.size = next;
    remember("text-size", next);
    setSizeState(next);
  };

  return <Context value={{ theme, size, toggleTheme, setSize }}>{children}</Context>;
}

export function usePreferences(): Preferences {
  const value = useContext(Context);
  if (!value) throw new Error("usePreferences needs PreferencesProvider");
  return value;
}
