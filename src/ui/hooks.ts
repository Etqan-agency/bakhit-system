"use client";
import { type RefObject, useLayoutEffect, useState, useSyncExternalStore } from "react";
import type { Viewport } from "./shell/geometry";

const PHONE = 900;
const onResize = (notify: () => void) => {
  window.addEventListener("resize", notify);
  return () => window.removeEventListener("resize", notify);
};

/** null while rendering on the server, where there is no window to measure */
export function useViewport(): Viewport | null {
  const size = useSyncExternalStore(
    onResize,
    () => `${window.innerWidth}x${window.innerHeight}`,
    () => "",
  );
  if (!size) return null;
  const [w = 0, h = 0] = size.split("x").map(Number);
  return { w, h, phone: w < PHONE };
}

export function useSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.offsetWidth, h: el.offsetHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}
